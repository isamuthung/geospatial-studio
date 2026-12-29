"""Cut features to a study boundary. Clip, export, and workflows all use this.

They used to carry their own versions, and the results disagreed: a project
could count 103 plants while its own export held 104.
"""

from __future__ import annotations


def cut_ctes(source: str, boundary: str = "sa") -> str:
    """CTEs ending in ``cut(id, properties, g)``.

    ``source`` selects ``id, properties, geom`` for candidate features, and
    ``boundary`` names an earlier CTE with one valid geometry ``g``.

    An official county line can hold ten thousand vertices, and comparing every
    feature with all of them is what made a clip slow. The line is split into
    short pieces, so a feature is tested against the few beside it. A feature
    touching none is wholly in or out, and one point settles which. Only those
    on the edge are cut, each against the part of the boundary around it.

    ``cut`` is materialized because callers read ``g`` several times, and
    Postgres would otherwise repeat the intersection for each read.
    """
    near = f"ST_MakeValid(ST_ClipByBox2D({boundary}.g, ST_Expand(feat.geom::box2d, 0.001)))"
    return f"""
        edge AS MATERIALIZED (
          SELECT ST_Subdivide(ST_Boundary(g), 128) AS e FROM {boundary}
        ),
        feat AS MATERIALIZED (
          SELECT
            s.id,
            s.properties,
            s.geom,
            ST_Dimension(s.geom) + 1 AS part,
            ST_Dimension(s.geom) > 0 AND EXISTS (
              SELECT 1 FROM edge WHERE edge.e && s.geom AND ST_Intersects(edge.e, s.geom)
            ) AS crosses
          FROM ({source}) s
        ),
        cut AS MATERIALIZED (
          SELECT
            feat.id,
            feat.properties,
            CASE
              WHEN feat.crosses THEN ST_CollectionExtract(
                ST_MakeValid(ST_Intersection(ST_MakeValid(feat.geom), {near})),
                feat.part
              )
              ELSE feat.geom
            END AS g
          FROM feat
          CROSS JOIN {boundary}
          WHERE feat.crosses
             OR ST_Intersects({boundary}.g, ST_PointOnSurface(feat.geom))
        )
    """
