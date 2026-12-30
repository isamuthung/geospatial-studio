"""Create the demo project from ``app/seed/demo/project.json``.

The file holds one saved workspace. Layers are written in it as
``{{layer:KEY}}`` and their catalog sources as ``{{source:KEY}}``, because
their ids are new on every install.

    python -m app.demo_project           create it if it is not there
    python -m app.demo_project --export "Project Name"
                                         write a project back to the file
"""

from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select

from app.auth import local_user
from app.db import SessionLocal
from app.models import CatalogSource, Project, ProjectLayer, ProjectWorkspaceState, WorkflowDefinition
from app.schemas import ProjectOnboardRequest

PROJECT_JSON = Path(__file__).resolve().parent / "seed" / "demo" / "project.json"


def fill_tokens(text: str, tokens: dict[str, str]) -> str:
    for token, value in tokens.items():
        text = text.replace("{{" + token + "}}", value)
    if any(mark in text for mark in ("{{layer:", "{{source:", "{{project")):
        raise ValueError("The demo project names a layer it does not create")
    return text


async def create(spec: dict[str, Any]) -> UUID | None:
    from app.routers.projects import onboard_project
    from app.services.card_template import parse_card_template
    from app.services.clip import clip_project_layers
    from app.services.spatial_ops import run_spatial_tool

    async with SessionLocal() as db:
        user = await local_user(db)
        if await db.scalar(select(Project.id).where(Project.name == spec["name"])):
            return None
        catalog_ids = [layer["catalogLayer"] for layer in spec["layers"]]
        rows = await db.execute(
            select(CatalogSource.layer_id, CatalogSource.id).where(
                CatalogSource.layer_id.in_([*catalog_ids, spec["boundary"]["catalogLayer"]])
            )
        )
        source_ids = {row[0]: row[1] for row in rows}
        created = await onboard_project(
            ProjectOnboardRequest(
                name=spec["name"],
                description=spec["description"],
                boundary={
                    "type": "catalog",
                    "sourceId": str(source_ids[spec["boundary"]["catalogLayer"]]),
                    "featureName": spec["boundary"]["featureName"],
                },
                selectedSourceIds=[source_ids[layer_id] for layer_id in catalog_ids],
            ),
            db,
            user,
        )
        project = await db.get(Project, created.id)
        assert project is not None
        layers = (
            await db.scalars(select(ProjectLayer).where(ProjectLayer.project_id == project.id))
        ).all()
        by_source = {layer.catalog_layer_id: layer for layer in layers}
        ids: dict[str, UUID] = {}
        for layer in spec["layers"]:
            row = by_source[layer["catalogLayer"]]
            row.display_title = layer["title"]
            row.card_template = parse_card_template(layer.get("card"))
            ids[layer["key"]] = row.id
        await clip_project_layers(db, project, list(ids.values()))

        for step in spec.get("tools", []):
            candidate = step.get("candidate")
            result = await run_spatial_tool(
                db,
                project_id=project.id,
                tool=step["tool"],
                layer_id=ids[step["layer"]],
                candidate_layer_id=ids[candidate] if candidate else None,
                params=step.get("params") or {},
                output=step.get("output"),
            )
            made = UUID(str(result.get("layerId") or result["layer"]["id"]))
            ids[step["key"]] = made
            row = await db.get(ProjectLayer, made)
            assert row is not None
            row.display_title = step["title"]
        await db.commit()

        tokens = {f"layer:{key}": str(value) for key, value in ids.items()}
        tokens["project"] = str(project.id)
        for layer in spec["layers"]:
            tokens[f"source:{layer['key']}"] = str(source_ids[layer["catalogLayer"]])
        state = await db.scalar(
            select(ProjectWorkspaceState).where(ProjectWorkspaceState.project_id == project.id)
        )
        assert state is not None
        # Without a saved workspace the project opens on the plain board.
        if spec.get("snapshot"):
            state.snapshot = json.loads(fill_tokens(json.dumps(spec["snapshot"]), tokens))
        for flow in spec.get("workflows", []):
            db.add(
                WorkflowDefinition(
                    id=uuid4(),
                    owner_user_id=user.id,
                    project_id=project.id,
                    client_id=flow["clientId"],
                    name=flow["name"],
                    definition=json.loads(fill_tokens(json.dumps(flow["definition"]), tokens)),
                )
            )
        await db.commit()
        return project.id


async def export(name: str) -> None:
    spec = json.loads(PROJECT_JSON.read_text(encoding="utf-8"))
    async with SessionLocal() as db:
        project = await db.scalar(select(Project).where(Project.name == name))
        if project is None:
            raise SystemExit(f"No project is named {name}.")
        layers = (
            await db.scalars(select(ProjectLayer).where(ProjectLayer.project_id == project.id))
        ).all()
        source_ids = dict(
            (
                await db.execute(
                    select(CatalogSource.layer_id, CatalogSource.id).where(
                        CatalogSource.layer_id.in_([row["catalogLayer"] for row in spec["layers"]])
                    )
                )
            )
            .tuples()
            .all()
        )
        known = {step["title"]: step["key"] for step in [*spec["layers"], *spec.get("tools", [])]}
        state = await db.scalar(
            select(ProjectWorkspaceState).where(ProjectWorkspaceState.project_id == project.id)
        )
        flows = (
            await db.scalars(
                select(WorkflowDefinition).where(WorkflowDefinition.project_id == project.id)
            )
        ).all()
        assert state is not None

        def tokenise(value: Any) -> Any:
            text = json.dumps(value).replace(str(project.id), "{{project}}")
            for row in spec["layers"]:
                source = str(source_ids[row["catalogLayer"]])
                text = text.replace(source, "{{source:" + row["key"] + "}}")
            for layer in layers:
                if str(layer.id) not in text:
                    continue
                if layer.display_title not in known:
                    raise SystemExit(f"{layer.display_title} is not listed in project.json.")
                text = text.replace(str(layer.id), "{{layer:" + known[layer.display_title] + "}}")
            return json.loads(text)

        cards = {layer.display_title: layer.card_template for layer in layers}
        for row in spec["layers"]:
            row["card"] = cards.get(row["title"])
        spec["snapshot"] = tokenise(state.snapshot)
        spec["workflows"] = [
            {"clientId": f.client_id, "name": f.name, "definition": tokenise(f.definition)}
            for f in flows
        ]
    PROJECT_JSON.write_text(
        json.dumps(spec, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    print(f"Wrote {PROJECT_JSON}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--export", metavar="NAME")
    args = parser.parse_args()
    if args.export:
        asyncio.run(export(args.export))
        return
    made = asyncio.run(create(json.loads(PROJECT_JSON.read_text(encoding="utf-8"))))
    print("The demo project is ready." if made else "The demo project is already there.")


if __name__ == "__main__":
    main()
