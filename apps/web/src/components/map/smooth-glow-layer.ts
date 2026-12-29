"use client";

import type { Map as MapLibreMap, MapSourceDataEvent } from "maplibre-gl";

import {
  collectGlowPaths,
  drawGlowSilhouette,
  emptyGlowPaths,
  type GlowPaths,
} from "@/lib/glow-silhouette";
import type { GlowSilhouetteStyle } from "@/lib/layer-symbology";

type GlowImpl = {
  id: string;
  type: "custom";
  renderingMode: "2d";
  spec: GlowSilhouetteStyle;
  sourceId: string;
  sourceLayer?: string;
  minzoom?: number;
  geomDirty: boolean;
  geomRev: number;
  paths: GlowPaths;
  key: string;
  detailZoom: number;
  failed: boolean;
  onAdd?: (map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext) => void;
  onRemove?: (map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext) => void;
  render: (gl: WebGLRenderingContext | WebGL2RenderingContext) => void;
};

const byMap = new WeakMap<MapLibreMap, Map<string, GlowImpl>>();

function layerMap(map: MapLibreMap): Map<string, GlowImpl> {
  let found = byMap.get(map);
  if (!found) {
    found = new Map();
    byMap.set(map, found);
  }
  return found;
}

export function ensureSmoothGlow(
  map: MapLibreMap,
  layerId: string,
  sourceId: string,
  spec: GlowSilhouetteStyle,
  opts?: { sourceLayer?: string; minzoom?: number; beforeId?: string },
) {
  const bucket = layerMap(map);
  let impl = bucket.get(layerId);
  if (!impl) {
    if (map.getLayer(layerId)) map.removeLayer(layerId);
    impl = createGlowLayer(layerId, sourceId);
    bucket.set(layerId, impl);
    try {
      map.addLayer(impl, opts?.beforeId);
    } catch {
      try {
        map.addLayer(impl);
      } catch {
        bucket.delete(layerId);
        return;
      }
    }
  }
  impl.spec = spec;
  const sourceChanged =
    impl.sourceId !== sourceId || impl.sourceLayer !== opts?.sourceLayer;
  impl.sourceId = sourceId;
  impl.sourceLayer = opts?.sourceLayer;
  impl.minzoom = opts?.minzoom;
  if (sourceChanged) impl.geomDirty = true;
  map.triggerRepaint();
}

function createGlowLayer(layerId: string, sourceId: string): GlowImpl {
  let map: MapLibreMap | null = null;
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  let texture: WebGLTexture | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  const mask = document.createElement("canvas").getContext("2d");
  const out = document.createElement("canvas").getContext("2d");
  const impl: GlowImpl = {
    id: layerId,
    type: "custom",
    renderingMode: "2d",
    spec: {
      color: "#93c5fd",
      opacity: 0,
      spread: 12,
      blur: 6,
      lines: true,
      points: false,
      pointRadius: 5,
    },
    sourceId,
    geomDirty: true,
    geomRev: 0,
    paths: emptyGlowPaths(),
    key: "",
    detailZoom: -1,
    failed: false,
    render() {
      return;
    },
  };

  function onSource(event: MapSourceDataEvent) {
    if (event.sourceId === impl.sourceId) impl.geomDirty = true;
  }

  function refreshGeometry() {
    if (!map || !impl.geomDirty) return;
    impl.geomDirty = false;
    impl.geomRev += 1;
    try {
      if (!map.getSource(impl.sourceId)) {
        impl.paths = emptyGlowPaths();
        return;
      }
      const features = map.querySourceFeatures(
        impl.sourceId,
        impl.sourceLayer ? { sourceLayer: impl.sourceLayer } : undefined,
      );
      impl.paths = collectGlowPaths(features, map.getZoom());
    } catch {
      impl.paths = emptyGlowPaths();
    }
  }

  function drawQuad(context: WebGLRenderingContext | WebGL2RenderingContext) {
    if (!program || !buffer || !texture || !out) return;
    const is2 = typeof WebGL2RenderingContext !== "undefined" && context instanceof WebGL2RenderingContext;
    context.useProgram(program);
    if (is2 && vao) context.bindVertexArray(vao);
    context.bindBuffer(context.ARRAY_BUFFER, buffer);
    const pos = context.getAttribLocation(program, "a_pos");
    const uv = context.getAttribLocation(program, "a_uv");
    context.enableVertexAttribArray(pos);
    context.enableVertexAttribArray(uv);
    context.vertexAttribPointer(pos, 2, context.FLOAT, false, 16, 0);
    context.vertexAttribPointer(uv, 2, context.FLOAT, false, 16, 8);
    context.activeTexture(context.TEXTURE0);
    context.bindTexture(context.TEXTURE_2D, texture);
    context.texImage2D(
      context.TEXTURE_2D,
      0,
      context.RGBA,
      context.RGBA,
      context.UNSIGNED_BYTE,
      out.canvas,
    );
    context.uniform1i(context.getUniformLocation(program, "u_tex"), 0);
    context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
    if (is2) context.bindVertexArray(null);
  }

  impl.onAdd = (nextMap, nextGl) => {
    map = nextMap;
    nextMap.on("sourcedata", onSource);
    const is2 = typeof WebGL2RenderingContext !== "undefined" && nextGl instanceof WebGL2RenderingContext;
    const vs = is2
      ? `#version 300 es
        in vec2 a_pos;
        in vec2 a_uv;
        out vec2 v_uv;
        void main() {
          v_uv = a_uv;
          gl_Position = vec4(a_pos, 0.0, 1.0);
        }`
      : `attribute vec2 a_pos;
        attribute vec2 a_uv;
        varying vec2 v_uv;
        void main() {
          v_uv = a_uv;
          gl_Position = vec4(a_pos, 0.0, 1.0);
        }`;
    const fs = is2
      ? `#version 300 es
        precision mediump float;
        uniform sampler2D u_tex;
        in vec2 v_uv;
        out vec4 fragColor;
        void main() {
          vec4 c = texture(u_tex, v_uv);
          fragColor = vec4(c.rgb * c.a, c.a);
        }`
      : `precision mediump float;
        uniform sampler2D u_tex;
        varying vec2 v_uv;
        void main() {
          vec4 c = texture2D(u_tex, v_uv);
          gl_FragColor = vec4(c.rgb * c.a, c.a);
        }`;
    const programOrNull = link(nextGl, vs, fs);
    if (!programOrNull) {
      impl.failed = true;
      return;
    }
    program = programOrNull;
    buffer = nextGl.createBuffer();
    nextGl.bindBuffer(nextGl.ARRAY_BUFFER, buffer);
    nextGl.bufferData(
      nextGl.ARRAY_BUFFER,
      new Float32Array([
        -1, -1, 0, 0,
        1, -1, 1, 0,
        -1, 1, 0, 1,
        1, 1, 1, 1,
      ]),
      nextGl.STATIC_DRAW,
    );
    if (is2) {
      vao = nextGl.createVertexArray();
      nextGl.bindVertexArray(vao);
      const pos = nextGl.getAttribLocation(program, "a_pos");
      const uv = nextGl.getAttribLocation(program, "a_uv");
      nextGl.enableVertexAttribArray(pos);
      nextGl.enableVertexAttribArray(uv);
      nextGl.vertexAttribPointer(pos, 2, nextGl.FLOAT, false, 16, 0);
      nextGl.vertexAttribPointer(uv, 2, nextGl.FLOAT, false, 16, 8);
      nextGl.bindVertexArray(null);
    }
    texture = nextGl.createTexture();
    nextGl.bindTexture(nextGl.TEXTURE_2D, texture);
    nextGl.texParameteri(nextGl.TEXTURE_2D, nextGl.TEXTURE_MIN_FILTER, nextGl.LINEAR);
    nextGl.texParameteri(nextGl.TEXTURE_2D, nextGl.TEXTURE_MAG_FILTER, nextGl.LINEAR);
    nextGl.texParameteri(nextGl.TEXTURE_2D, nextGl.TEXTURE_WRAP_S, nextGl.CLAMP_TO_EDGE);
    nextGl.texParameteri(nextGl.TEXTURE_2D, nextGl.TEXTURE_WRAP_T, nextGl.CLAMP_TO_EDGE);
  };

  impl.onRemove = (nextMap, nextGl) => {
    nextMap.off("sourcedata", onSource);
    if (program) nextGl.deleteProgram(program);
    if (buffer) nextGl.deleteBuffer(buffer);
    if (texture) nextGl.deleteTexture(texture);
    if (vao && nextGl instanceof WebGL2RenderingContext) nextGl.deleteVertexArray(vao);
    program = null;
    buffer = null;
    texture = null;
    vao = null;
    map = null;
    layerMap(nextMap).delete(layerId);
  };

  impl.render = (nextGl) => {
    if (impl.failed || !map || !mask || !out || !program) return;
    if (impl.spec.opacity <= 0) return;
    const zoom = map.getZoom();
    if (impl.minzoom != null && zoom < impl.minzoom) return;
    const detailZoom = Math.round(zoom * 2) / 2;
    if (detailZoom !== impl.detailZoom) {
      impl.detailZoom = detailZoom;
      impl.geomDirty = true;
    }
    refreshGeometry();
    const canvas = nextGl.canvas as HTMLCanvasElement;
    const cssWidth = canvas.clientWidth || canvas.width;
    const cssHeight = canvas.clientHeight || canvas.height;
    if (cssWidth < 2 || cssHeight < 2) return;
    const dpr = cssWidth > 0 ? canvas.width / cssWidth : 1;
    const center = map.getCenter();
    const bounds = map.getBounds();
    const key = [
      canvas.width,
      canvas.height,
      zoom.toFixed(3),
      center.lng.toFixed(5),
      center.lat.toFixed(5),
      map.getBearing().toFixed(2),
      map.getPitch().toFixed(2),
      impl.geomRev,
      impl.paths.lines.length,
      impl.paths.shapes?.length ?? 0,
      impl.paths.points.length,
      impl.spec.color,
      impl.spec.opacity,
      impl.spec.spread,
      impl.spec.blur,
      impl.spec.lines ? 1 : 0,
      impl.spec.points ? 1 : 0,
    ].join(":");
    if (key !== impl.key) {
      impl.key = key;
      try {
        drawGlowSilhouette(
          out,
          mask,
          impl.paths,
          (lng, lat) => {
            const pt = map!.project([lng, lat]);
            return { x: pt.x, y: pt.y };
          },
          impl.spec,
          zoom,
          cssWidth,
          cssHeight,
          dpr,
          {
            west: bounds.getWest(),
            south: bounds.getSouth(),
            east: bounds.getEast(),
            north: bounds.getNorth(),
          },
        );
      } catch {
        return;
      }
    }
    const depth = nextGl.isEnabled(nextGl.DEPTH_TEST);
    nextGl.disable(nextGl.DEPTH_TEST);
    nextGl.pixelStorei(nextGl.UNPACK_FLIP_Y_WEBGL, 1);
    drawQuad(nextGl);
    nextGl.pixelStorei(nextGl.UNPACK_FLIP_Y_WEBGL, 0);
    if (depth) nextGl.enable(nextGl.DEPTH_TEST);
  };

  return impl;
}

function link(
  context: WebGLRenderingContext | WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
): WebGLProgram | null {
  const vs = context.createShader(context.VERTEX_SHADER);
  const fs = context.createShader(context.FRAGMENT_SHADER);
  if (!vs || !fs) return null;
  context.shaderSource(vs, vsSource);
  context.compileShader(vs);
  context.shaderSource(fs, fsSource);
  context.compileShader(fs);
  if (!context.getShaderParameter(vs, context.COMPILE_STATUS)) return null;
  if (!context.getShaderParameter(fs, context.COMPILE_STATUS)) return null;
  const program = context.createProgram();
  if (!program) return null;
  context.attachShader(program, vs);
  context.attachShader(program, fs);
  context.linkProgram(program);
  if (!context.getProgramParameter(program, context.LINK_STATUS)) return null;
  return program;
}
