"""Inspect the actual authored Babylon geometry with neutral offline lighting.

This is an asset review aid, not a browser screenshot or game visual gate.
Generate mesh input with TCR_EXPORT_CAR_ART=1 npx vitest run tests/car-art.test.ts.
Run: blender -b -t 2 --python tools/art/render_vehicle_inspection.py -- \
  --input /tmp/tcr-car-art/atlas-v16.json --output /tmp/car-inspection --view front
"""
import argparse
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def point(value):
    """Rotate metre coordinates; no geometry scaling or cosmetic deformation."""
    return (value[0], -value[2], value[1])


def material(properties, materials):
    key = properties["name"]
    if key in materials:
        return materials[key]
    result = bpy.data.materials.new(key)
    result.use_nodes = True
    nodes = result.node_tree.nodes
    links = result.node_tree.links
    shader = nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*properties["color"], 1)
    shader.inputs["Metallic"].default_value = properties["metallic"] or 0
    shader.inputs["Roughness"].default_value = properties["roughness"] or 0.05
    shader.inputs["Coat Weight"].default_value = properties["clearcoat"]
    shader.inputs["Coat Roughness"].default_value = 0.11
    emission = [0, 0, 0] if properties.get("emissiveTextureOmitted") else properties["emission"]
    shader.inputs["Emission Color"].default_value = (*emission, 1)
    shader.inputs["Emission Strength"].default_value = 1
    if properties["alpha"] < 1:
        # Match the actual simple transparent surface rather than inventing
        # a multi-layer refractive windshield that the game does not render.
        mix = nodes.new("ShaderNodeMixShader")
        transparent = nodes.new("ShaderNodeBsdfTransparent")
        mix.inputs[0].default_value = properties["alpha"]
        links.new(transparent.outputs[0], mix.inputs[1])
        links.new(shader.outputs[0], mix.inputs[2])
        links.new(mix.outputs[0], nodes.get("Material Output").inputs["Surface"])
    else:
        # Babylon opaque materials cull their backs. Preserve that here so
        # inward faces cannot be hidden by Blender's usual two-sided shading.
        geometry = nodes.new("ShaderNodeNewGeometry")
        transparent = nodes.new("ShaderNodeBsdfTransparent")
        mix = nodes.new("ShaderNodeMixShader")
        links.new(geometry.outputs["Backfacing"], mix.inputs[0])
        links.new(shader.outputs[0], mix.inputs[1])
        links.new(transparent.outputs[0], mix.inputs[2])
        links.new(mix.outputs[0], nodes.get("Material Output").inputs["Surface"])
    materials[key] = result
    return result


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def area(name, location, energy, size, target):
    source = bpy.data.lights.new(name, "AREA")
    source.energy = energy
    source.shape = "DISK"
    source.size = size
    obj = bpy.data.objects.new(name, source)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    aim(obj, target)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--view", choices=["front", "rear", "side", "cockpit", "wheel"], default="front")
    parser.add_argument("--samples", type=int, default=24)
    parser.add_argument("--format", choices=["PNG", "JPEG"], default="PNG")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    data = json.loads(args.input.read_text())
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials = {}
    for source in data["meshes"]:
        vertices = [point(source["positions"][i:i + 3]) for i in range(0, len(source["positions"]), 3)]
        # Babylon LH front faces use Cross(c-a,b-a); Blender uses Cross(b-a,c-a).
        triangles = [(source["indices"][i], source["indices"][i + 2], source["indices"][i + 1])
                     for i in range(0, len(source["indices"]), 3)]
        mesh = bpy.data.meshes.new(source["name"])
        mesh.from_pydata(vertices, [], triangles)
        mesh.update()
        for polygon in mesh.polygons:
            polygon.use_smooth = True
        if source.get("normals"):
            mesh.normals_split_custom_set_from_vertices([point(source["normals"][i:i + 3])
                                                        for i in range(0, len(source["normals"]), 3)])
        obj = bpy.data.objects.new(source["name"], mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(material(source["material"], materials))
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.005))
    ground = bpy.context.object
    ground.name = "inspection-ground"
    ground_material = bpy.data.materials.new("neutral-matte-ground")
    ground_material.diffuse_color = (0.15, 0.17, 0.18, 1)
    ground.data.materials.append(ground_material)
    world = bpy.data.worlds.new("neutral-studio")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.24, 0.28, 0.32, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.35
    scene = bpy.context.scene
    scene.world = world
    area("front-softbox", (1.2, -3.8, 6), 1400, 5, (0, 0, 0))
    area("rear-rim", (-3.2, 3.4, 4), 1000, 4, (0, 0, 0.5))
    area("side-strip", (4.5, 1, 2.8), 750, 3, (0, 0, 0.5))
    camera_data = bpy.data.cameras.new("inspection-camera")
    camera = bpy.data.objects.new("inspection-camera", camera_data)
    bpy.context.collection.objects.link(camera)
    camera_data.lens = 52
    target = (0, 0, 0.65)
    camera.location = {"front": (5.4, -7.6, 3.0), "rear": (-5.4, 7.6, 3.0),
                       "side": (7.8, 0, 1.65), "wheel": (2.5, -2.4, 0.9),
                       "cockpit": point(data.get("cockpitEye", [-0.34, 1.0, 0]))}[args.view]
    if args.view == "side":
        camera_data.type = "ORTHO"
        camera_data.ortho_scale = 6.2
    if args.view == "wheel":
        target = (0.82, -1.4, 0.36)
        camera_data.lens = 70
    if args.view == "cockpit":
        target = (camera.location.x, -3.0, camera.location.z - 0.12)
        camera_data.lens = 22
    aim(camera, target)
    scene.camera = camera
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = False  # Packaged Blender lacks OpenImageDenoise.
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 2
    scene.render.resolution_x = 960
    scene.render.resolution_y = 600
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = args.format
    scene.render.image_settings.quality = 93
    scene.view_settings.view_transform = "AgX"
    args.output.mkdir(parents=True, exist_ok=True)
    extension = 'png' if args.format == 'PNG' else 'jpg'
    scene.render.filepath = str(args.output / f'{data["id"]}-{args.view}-offline-mesh-inspection.{extension}')
    bpy.ops.render.render(write_still=True)
    print(json.dumps({"id": data["id"], "view": args.view, "output": scene.render.filepath,
                      "scope": "offline exact-mesh inspection; not browser visual acceptance",
                      "triangles": sum(len(m["indices"]) // 3 for m in data["meshes"])}))


if __name__ == "__main__":
    main()
