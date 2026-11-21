# Blender 5.x - Bake materials to GLB-friendly PBR textures
# Target: active/selected mesh, preferably o_body_cf.001
#
# Creates one set of maps per material slot:
#   Base Color (sRGB), Roughness (Non-Color), Metallic (Non-Color),
#   Normal (Non-Color)
#
# IMPORTANT:
# - Save the .blend file before running, so the output folder can be created
#   beside it. If the .blend is unsaved, output goes to Blender's temp folder.
# - Baking requires a valid UV map and Cycles.
# - The source materials are not deleted. New materials are assigned to this
#   object after baking; the original materials remain in the .blend file.
# - Complex materials with multiple Principled shaders, shader mixes, or
#   procedural effects may need a visual check after baking.

import bpy
import os
import traceback

# --------------------------- USER SETTINGS ---------------------------

TARGET_OBJECT_NAME = "o_body_cf.001"   # Set to "" to use the active mesh object
TEXTURE_SIZE = 4096
BAKE_MARGIN = 16
BAKE_SAMPLES = 16          # Límite fijo: no hereda los samples del proyecto
USE_GPU = True             # Intenta usar NVIDIA OptiX; si falla, usa CPU
OUTPUT_FOLDER_NAME = "Baked_GLTF_Textures"

BAKE_BASE_COLOR = True
BAKE_ROUGHNESS = True
BAKE_METALLIC = True
BAKE_NORMAL = True

# Keep False to inspect the baked materials first, then export manually.
# If True, exports the active target object only as a GLB after baking.
EXPORT_GLB = False
GLB_FILENAME = "baked_character.glb"

# --------------------------------------------------------------------

def log(message):
    print("[PBR BAKE] " + str(message))

def get_target_object():
    obj = bpy.data.objects.get(TARGET_OBJECT_NAME) if TARGET_OBJECT_NAME else bpy.context.active_object
    if obj is None:
        obj = bpy.context.active_object
    if obj is None or obj.type != 'MESH':
        raise RuntimeError(
            "No se encontró un objeto MESH. Selecciona la malla o revisa TARGET_OBJECT_NAME."
        )
    return obj

def get_output_dir():
    if bpy.data.filepath:
        base = os.path.dirname(bpy.data.filepath)
    else:
        base = bpy.app.tempdir
        log("El .blend no está guardado: se usarán las carpetas temporales de Blender.")
    folder = os.path.join(base, OUTPUT_FOLDER_NAME)
    os.makedirs(folder, exist_ok=True)
    return folder

def safe_name(name):
    return "".join(c if c.isalnum() or c in ("_", "-") else "_" for c in name)

def active_uv_map(obj):
    if not obj.data.uv_layers:
        raise RuntimeError("El objeto no tiene UV Maps. Este script requiere UVs existentes.")
    uv = obj.data.uv_layers.active
    if uv is None:
        uv = obj.data.uv_layers[0]
        obj.data.uv_layers.active_index = 0
    # The active UV layer is also the render UV layer.
    for layer in obj.data.uv_layers:
        layer.active_render = (layer == uv)
    log("UV utilizado: " + uv.name)

def find_principled(material):
    if not material or not material.use_nodes or not material.node_tree:
        return None
    nodes = material.node_tree.nodes
    output = next((n for n in nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None)
    if output and output.inputs.get("Surface") and output.inputs["Surface"].is_linked:
        node = output.inputs["Surface"].links[0].from_node
        if node.type == 'BSDF_PRINCIPLED':
            return node
    # Fallback: first Principled node in the material.
    return next((n for n in nodes if n.type == 'BSDF_PRINCIPLED'), None)

def create_image(name, filepath, colorspace):
    image = bpy.data.images.new(
        name=name,
        width=TEXTURE_SIZE,
        height=TEXTURE_SIZE,
        alpha=True,
        float_buffer=False
    )
    try:
        image.colorspace_settings.name = colorspace
    except Exception:
        log("No se pudo establecer el espacio de color %s para %s" % (colorspace, name))
    image.file_format = 'PNG'
    image.filepath_raw = filepath
    return image

def add_target_image_node(material, image):
    material.use_nodes = True
    nodes = material.node_tree.nodes
    for node in nodes:
        node.select = False
    node = nodes.new("ShaderNodeTexImage")
    node.name = "BAKE_TARGET_" + image.name
    node.label = "BAKE TARGET - " + image.name
    node.image = image
    node.select = True
    nodes.active = node
    return node

def make_emission_bake_material(source_material, image, socket_name):
    """Copy source material, route one Principled input into Emission, and target image."""
    temp = source_material.copy()
    temp.name = source_material.name + "__TEMP_BAKE_" + socket_name
    temp.use_nodes = True
    tree = temp.node_tree
    nodes = tree.nodes
    links = tree.links

    principled = find_principled(temp)
    if principled is None:
        raise RuntimeError(
            "El material '%s' no contiene un Principled BSDF identificable. "
            "No se puede hornear %s automáticamente." % (source_material.name, socket_name)
        )

    source_socket = principled.inputs.get(socket_name)
    if source_socket is None:
        raise RuntimeError("No existe la entrada '%s' en %s." % (socket_name, source_material.name))

    output = next((n for n in nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None)
    if output is None:
        output = nodes.new("ShaderNodeOutputMaterial")

    emission = nodes.new("ShaderNodeEmission")
    emission.location = (output.location.x - 220, output.location.y)

    # Reuse the upstream link if present; otherwise use the socket's current value.
    if source_socket.is_linked:
        source_link = source_socket.links[0]
        links.new(source_link.from_socket, emission.inputs["Color"])
    else:
        value = source_socket.default_value
        try:
            emission.inputs["Color"].default_value = value
        except Exception:
            emission.inputs["Color"].default_value = (float(value),) * 3 + (1.0,)

    # Replace only the active output's Surface connection in the temporary copy.
    for link in list(output.inputs["Surface"].links):
        links.remove(link)
    links.new(emission.outputs["Emission"], output.inputs["Surface"])

    add_target_image_node(temp, image)
    return temp

def make_normal_bake_material(source_material, image):
    temp = source_material.copy()
    temp.name = source_material.name + "__TEMP_BAKE_NORMAL"
    add_target_image_node(temp, image)
    return temp

def configure_cycles_device(scene):
    """Try NVIDIA OptiX first; fall back to CPU if no supported GPU is enabled."""
    if not USE_GPU:
        scene.cycles.device = 'CPU'
        log("Dispositivo de bake: CPU (configurado por el usuario).")
        return

    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        # RTX cards use OptiX. If unavailable, try CUDA.
        configured = False
        for backend in ("OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                devices = list(prefs.devices)
                gpu_devices = [d for d in devices if getattr(d, "type", "") != 'CPU']
                if gpu_devices:
                    for device in devices:
                        device.use = (getattr(device, "type", "") != 'CPU')
                    scene.cycles.device = 'GPU'
                    log("Dispositivo de bake: GPU (%s): %s" % (
                        backend, ", ".join(getattr(d, "name", "GPU") for d in gpu_devices)))
                    configured = True
                    break
            except Exception as backend_error:
                log("No se pudo activar %s: %s" % (backend, backend_error))
        if not configured:
            scene.cycles.device = 'CPU'
            log("No se detectó una GPU Cycles utilizable; se usará CPU.")
    except Exception as exc:
        scene.cycles.device = 'CPU'
        log("No se pudo configurar GPU (%s). Se usará CPU." % exc)

def save_image(image, filepath):
    image.filepath_raw = filepath
    image.file_format = 'PNG'
    image.save()
    image.pack()
    log("Guardada: " + filepath)

def assign_temp_materials(obj, materials):
    for index, material in enumerate(materials):
        obj.material_slots[index].material = material

def bake_pass(obj, temp_materials, bake_type, pass_label):
    assign_temp_materials(obj, temp_materials)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)

    # Make sure the target object is the only selected object for the bake.
    for other in bpy.context.selected_objects:
        if other != obj:
            other.select_set(False)

    if bake_type == 'EMIT':
        bpy.ops.object.bake(type='EMIT')
    elif bake_type == 'NORMAL':
        bpy.ops.object.bake(type='NORMAL')
    else:
        bpy.ops.object.bake(type=bake_type)
    log("Bake completado: " + pass_label)

def main():
    obj = get_target_object()
    if obj.data.users > 1:
        log("La malla tiene varios usuarios; se crea una copia para no modificar otros objetos.")
        obj.data = obj.data.copy()

    active_uv_map(obj)

    if len(obj.material_slots) == 0:
        raise RuntimeError("El objeto no tiene slots de materiales.")

    originals = [slot.material for slot in obj.material_slots]
    if any(mat is None for mat in originals):
        raise RuntimeError("Hay slots de material vacíos. Asigna materiales antes de hornear.")

    output_dir = get_output_dir()
    texture_records = [{} for _ in originals]

    scene = bpy.context.scene
    old_engine = scene.render.engine
    old_cycles_samples = scene.cycles.samples if hasattr(scene, "cycles") else None
    old_cycles_device = scene.cycles.device if hasattr(scene, "cycles") else "CPU"
    old_margin = scene.render.bake.margin
    old_use_clear = scene.render.bake.use_clear
    old_normal_space = scene.render.bake.normal_space
    old_normal_r = scene.render.bake.normal_r
    old_normal_g = scene.render.bake.normal_g
    old_normal_b = scene.render.bake.normal_b

    temp_materials_all = []
    new_images = []

    try:
        scene.render.engine = 'CYCLES'
        scene.cycles.samples = BAKE_SAMPLES
        configure_cycles_device(scene)
        log("Samples de bake fijados en %d" % BAKE_SAMPLES)
        scene.render.bake.margin = BAKE_MARGIN
        scene.render.bake.use_clear = True
        scene.render.bake.normal_space = 'TANGENT'
        scene.render.bake.normal_r = 'POS_X'
        scene.render.bake.normal_g = 'POS_Y'
        scene.render.bake.normal_b = 'POS_Z'

        # Each pass bakes the whole mesh. Each material slot has its own image
        # target, so only the faces using that material write to its image.
        passes = []
        if BAKE_BASE_COLOR:
            passes.append(("BaseColor", "Base Color", "sRGB", 'EMIT'))
        if BAKE_ROUGHNESS:
            passes.append(("Roughness", "Roughness", "Non-Color", 'EMIT'))
        if BAKE_METALLIC:
            passes.append(("Metallic", "Metallic", "Non-Color", 'EMIT'))
        if BAKE_NORMAL:
            passes.append(("Normal", None, "Non-Color", 'NORMAL'))

        for pass_key, socket_name, colorspace, bake_type in passes:
            log("Preparando pase: " + pass_key)
            temp_materials = []

            for slot_index, source_mat in enumerate(originals):
                mat_tag = safe_name(source_mat.name)
                image_name = "%s_%s_%02d" % (mat_tag, pass_key, slot_index)
                filepath = os.path.join(output_dir, image_name + ".png")
                image = create_image(image_name, filepath, colorspace)
                new_images.append(image)
                texture_records[slot_index][pass_key] = image

                if pass_key == "Normal":
                    temp = make_normal_bake_material(source_mat, image)
                else:
                    temp = make_emission_bake_material(source_mat, image, socket_name)
                temp_materials.append(temp)
                temp_materials_all.append(temp)

            bake_pass(obj, temp_materials, bake_type, pass_key)

            for slot_index in range(len(originals)):
                save_image(
                    texture_records[slot_index][pass_key],
                    texture_records[slot_index][pass_key].filepath_raw
                )

        # Restore original materials before building the final GLB-friendly ones.
        assign_temp_materials(obj, originals)

        # Create one simple Principled material per material slot.
        final_materials = []
        for slot_index, source_mat in enumerate(originals):
            final_mat = bpy.data.materials.new(name=source_mat.name + "_GLB")
            final_mat.use_nodes = True
            nodes = final_mat.node_tree.nodes
            links = final_mat.node_tree.links
            principled = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
            principled.location = (0, 0)

            output = next(n for n in nodes if n.type == 'OUTPUT_MATERIAL')
            output.location = (300, 0)

            record = texture_records[slot_index]

            if "BaseColor" in record:
                tex = nodes.new("ShaderNodeTexImage")
                tex.image = record["BaseColor"]
                tex.label = "Baked Base Color"
                tex.location = (-400, 200)
                tex.interpolation = 'Linear'
                links.new(tex.outputs["Color"], principled.inputs["Base Color"])
                principled.inputs["Alpha"].default_value = 1.0

            if "Roughness" in record:
                tex = nodes.new("ShaderNodeTexImage")
                tex.image = record["Roughness"]
                tex.image.colorspace_settings.name = 'Non-Color'
                tex.label = "Baked Roughness"
                tex.location = (-400, -20)
                links.new(tex.outputs["Color"], principled.inputs["Roughness"])

            if "Metallic" in record:
                tex = nodes.new("ShaderNodeTexImage")
                tex.image = record["Metallic"]
                tex.image.colorspace_settings.name = 'Non-Color'
                tex.label = "Baked Metallic"
                tex.location = (-400, -220)
                links.new(tex.outputs["Color"], principled.inputs["Metallic"])

            if "Normal" in record:
                tex = nodes.new("ShaderNodeTexImage")
                tex.image = record["Normal"]
                tex.image.colorspace_settings.name = 'Non-Color'
                tex.label = "Baked Tangent Normal"
                tex.location = (-650, -440)

                normal_map = nodes.new("ShaderNodeNormalMap")
                normal_map.location = (-250, -440)
                links.new(tex.outputs["Color"], normal_map.inputs["Color"])
                links.new(normal_map.outputs["Normal"], principled.inputs["Normal"])

            final_materials.append(final_mat)

        assign_temp_materials(obj, final_materials)

        # Save the .blend so the new materials and packed maps remain available.
        log("Materiales simplificados asignados al objeto: " + obj.name)
        log("Texturas exportables en: " + output_dir)

        if EXPORT_GLB:
            glb_path = os.path.join(output_dir, GLB_FILENAME)
            bpy.ops.object.select_all(action='DESELECT')
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.export_scene.gltf(
                filepath=glb_path,
                export_format='GLB',
                use_selection=True,
                export_materials='EXPORT'
            )
            log("GLB exportado: " + glb_path)

        log("PROCESO TERMINADO. Revisa el modelo en Material Preview antes de exportar.")

    except Exception:
        # On error, restore source materials so the object is not left with temp materials.
        try:
            assign_temp_materials(obj, originals)
        except Exception:
            pass
        log("ERROR durante el proceso:")
        traceback.print_exc()
        raise

    finally:
        # Restore render settings. The object keeps the newly baked materials
        # on success, or original materials on failure.
        scene.render.engine = old_engine
        scene.render.bake.margin = old_margin
        scene.render.bake.use_clear = old_use_clear
        scene.render.bake.normal_space = old_normal_space
        scene.render.bake.normal_r = old_normal_r
        scene.render.bake.normal_g = old_normal_g
        scene.render.bake.normal_b = old_normal_b
        if old_cycles_samples is not None:
            scene.cycles.samples = old_cycles_samples
        scene.cycles.device = old_cycles_device

        # Remove temporary material copies; the final materials use the baked images.
        for temp in temp_materials_all:
            try:
                bpy.data.materials.remove(temp, do_unlink=True)
            except Exception:
                pass

if __name__ == "__main__":
    main()
