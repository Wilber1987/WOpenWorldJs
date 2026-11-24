
# ============================================================
# REPARACION DETERMINISTA BLENDER
# MODULO: HAIR / CLOTHING / ACCESSORIES
#
# Excluye completamente:
#   SKIN / BODY / HEAD / EYES
#
# Conserva:
#   HAIR / CLOTHING / ACCESSORIES / OTHER
#
# ============================================================

import bpy
import os
import re
import bmesh


# ============================================================
# 1. CONFIGURACION
# ============================================================

CHARACTER = "20261123091005_Alexandra"

DRY_RUN = False
SAVE_COPY = True

BASE_DIR = r"D:\repos\GamesDeploiment"
EXPORT_DIR = r"D:\games\HoneySelect 2 DX R14\Export"

COPY_PATH = os.path.join(
    BASE_DIR,
    f"{CHARACTER}_rep.blend"
)

TEX_DIR = os.path.join(
    EXPORT_DIR,
    CHARACTER,
    "Textures"
)


# ============================================================
# 2. CONFIGURACION DEL PELO
# ============================================================

HAIR_COLOR_KEY = "silver"

HAIR_ALPHA_GAMMA = 0.05
HAIR_CLIP = 0.5
HAIR_ROUGH = 0.38


HAIR_COLORS = {

    "blonde": (0.72, 0.58, 0.34),
    "platinum_blonde": (0.90, 0.85, 0.70),
    "golden_blonde": (0.95, 0.72, 0.25),
    "honey_blonde": (0.82, 0.65, 0.38),

    "light_brown": (0.45, 0.32, 0.20),
    "brown": (0.28, 0.19, 0.12),
    "chestnut": (0.40, 0.20, 0.12),
    "dark_brown": (0.15, 0.10, 0.07),
    "black": (0.05, 0.04, 0.04),

    "blue_black": (0.03, 0.05, 0.13),
    "gray": (0.45, 0.45, 0.48),
    "silver": (0.75, 0.75, 0.78),
    "white": (0.92, 0.92, 0.95),

    "red": (0.45, 0.12, 0.06),
    "ginger": (0.75, 0.30, 0.08),

    "pink": (1.00, 0.35, 0.65),
    "hot_pink": (1.00, 0.05, 0.45),
    "purple": (0.45, 0.15, 0.75),
    "violet": (0.55, 0.10, 0.90),

    "blue": (0.05, 0.25, 0.80),
    "sky_blue": (0.30, 0.70, 1.00),
    "cyan": (0.00, 0.85, 0.95),

    "green": (0.10, 0.55, 0.15),
    "emerald": (0.00, 0.65, 0.35),

}


HAIRC = HAIR_COLORS[HAIR_COLOR_KEY]


# ============================================================
# 3. CAPAS QUE SE DEBEN ELIMINAR
# ============================================================

REMOVE_COVER_LAYERS = True

KILL_KEYS = (
    "namida",
    "tear",
    "eyeshadow",
    "eyekage",
)

# Si el objeto completo contiene alguno de estos nombres,
# se oculta en lugar de procesar sus materiales.

HIDE_OBJECT_KEYS = (
    "namida",
    "tear",
    "eyeshadow",
    "eyekage",
)


# ============================================================
# 4. UTILIDADES
# ============================================================

def norm(name):

    return re.sub(
        r"\.\d{3}$",
        "",
        name
    ).strip().lower()


def is_maintex(name):

    n = name.lower()

    return (
        "_maintex" in n
        and "detailmaintex" not in n
    )


# ============================================================
# 5. CARGA DE TEXTURAS
# ============================================================

FILES = (
    sorted(os.listdir(TEX_DIR))
    if os.path.isdir(TEX_DIR)
    else []
)

IMGS = {
    i.name.lower(): i
    for i in bpy.data.images
}


def load_img(name):

    key = name.lower()

    if key in IMGS:

        img = IMGS[key]

        if img.size[0] == 0 and img.filepath:

            try:
                img.reload()
            except Exception:
                pass

        return img

    path = os.path.join(TEX_DIR, name)

    if os.path.isfile(path):

        img = bpy.data.images.load(
            path,
            check_existing=True
        )

        IMGS[img.name.lower()] = img

        return img

    return None


def find_file(*must, exclude=()):

    for filename in FILES:

        lf = filename.lower()

        if not is_maintex(lf):
            continue

        if all(k in lf for k in must) and not any(
            x in lf for x in exclude
        ):

            return filename

    return None


# ============================================================
# 6. LOCALIZACION DE TEXTURAS EN MATERIALES
# ============================================================

def imgs_in_mat(mat):

    """
    Busca las imágenes que el material ya utiliza.
    También recorre nodos de grupo.
    """

    out = []
    seen = set()

    def walk(nt, depth=0):

        if (
            nt is None
            or id(nt) in seen
            or depth > 6
        ):
            return

        seen.add(id(nt))

        for node in nt.nodes:

            if node.type == "TEX_IMAGE":

                if node.image:
                    out.append(node.image)

            elif node.type == "GROUP":

                if node.node_tree:
                    walk(
                        node.node_tree,
                        depth + 1
                    )

    if mat.use_nodes:
        walk(mat.node_tree)

    return out


GLOBAL_IMGS = [
    img for img in bpy.data.images
    if is_maintex(img.name)
]


def pick(candidates, must=(), exclude=()):

    for img in candidates:

        name = img.name.lower()

        if not is_maintex(name):
            continue

        if all(k in name for k in must):

            if not any(x in name for x in exclude):
                return img

    return None


def resolve_tex(kind, material_key, mat):

    # 1. Textura original del propio material

    img = pick(
        imgs_in_mat(mat)
    )

    if img:
        return img, "MATERIAL"

    # 2. Textura existente en el Blend

    img = pick(
        GLOBAL_IMGS,
        must=(material_key,)
    )

    if img:
        return img, "BLEND"

    # 3. Búsqueda semántica

    if kind == "HAIR":

        img = pick(
            GLOBAL_IMGS,
            must=("hair",)
        )

    else:

        img = None

    if img:
        return img, "SEMANTICO"

    # 4. Último recurso: disco

    filename = find_file(material_key)

    if filename:

        img = load_img(filename)

        if img:
            return img, "DISCO"

    return None, "NO ENCONTRADA"


# ============================================================
# 7. UTILIDADES DE MATERIALES
# ============================================================

def setv(bsdf, name, value):

    socket = bsdf.inputs.get(name)

    if socket is not None and not socket.is_linked:

        try:
            socket.default_value = value
        except Exception:
            pass


def alpha_mode(mat, mode, cut=0.5):

    if hasattr(mat, "blend_method"):

        try:
            mat.blend_method = mode
        except Exception:
            pass

    if hasattr(mat, "surface_render_method"):

        try:
            mat.surface_render_method = "DITHERED"
        except Exception:
            pass

    if hasattr(mat, "alpha_threshold"):

        mat.alpha_threshold = cut


def new_bsdf(mat):

    mat.use_nodes = True

    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new(
        "ShaderNodeOutputMaterial"
    )

    bsdf = nt.nodes.new(
        "ShaderNodeBsdfPrincipled"
    )

    nt.links.new(
        bsdf.outputs["BSDF"],
        out.inputs["Surface"]
    )

    setv(bsdf, "Metallic", 0.0)
    setv(bsdf, "Roughness", 0.5)
    setv(bsdf, "IOR", 1.45)

    setv(bsdf, "Emission Strength", 0.0)

    if "Emission Color" in bsdf.inputs:

        bsdf.inputs[
            "Emission Color"
        ].default_value = (0, 0, 0, 1)

    mat.use_backface_culling = False

    return nt, bsdf


# ============================================================
# 8. DETECCION DE ALPHA CUTOUT
# ============================================================

def alpha_cutout(img):

    try:

        w, h = img.size

        if w == 0:
            return False

        pixels = [0.0] * (w * h * 4)

        img.pixels.foreach_get(pixels)

        alpha = pixels[3::4]

        return (
            max(alpha) > 0.5
            and sum(a > 0.5 for a in alpha) / len(alpha)
            < 0.995
        )

    except Exception:

        return False


# ============================================================
# 9. REPARACION DEL PELO
# ============================================================

def apply_hair(mat, img, obj):

    nt, bsdf = new_bsdf(mat)

    bsdf.inputs[
        "Base Color"
    ].default_value = (*HAIRC, 1)

    setv(bsdf, "Roughness", HAIR_ROUGH)
    setv(bsdf, "Metallic", 0.0)

    if img:

        tex = nt.nodes.new(
            "ShaderNodeTexImage"
        )

        tex.image = img

        img.colorspace_settings.name = "sRGB"
        img.alpha_mode = "STRAIGHT"

        # Buscar UV con alpha útil

        best = None
        best_value = -1

        for uv in obj.data.uv_layers:

            try:

                value = alpha_mean(img, uv)

                if value > best_value:

                    best_value = value
                    best = uv.name

            except NameError:

                # alpha_mean se implementa debajo
                pass

        if best:

            uv_node = nt.nodes.new(
                "ShaderNodeUVMap"
            )

            uv_node.uv_map = best

            nt.links.new(
                uv_node.outputs["UV"],
                tex.inputs["Vector"]
            )

        power = nt.nodes.new(
            "ShaderNodeMath"
        )

        power.operation = "POWER"

        power.inputs[1].default_value = (
            HAIR_ALPHA_GAMMA
        )

        nt.links.new(
            tex.outputs["Alpha"],
            power.inputs[0]
        )

        nt.links.new(
            power.outputs["Value"],
            bsdf.inputs["Alpha"]
        )

        alpha_mode(
            mat,
            "CLIP",
            HAIR_CLIP
        )

    else:

        alpha_mode(
            mat,
            "OPAQUE"
        )


# ============================================================
# 10. ALPHA MEDIO DE TEXTURA POR UV
# ============================================================

def alpha_mean(img, uv):

    try:

        w, h = img.size

        if w == 0:
            return 0.0

        px = [0.0] * (w * h * 4)

        img.pixels.foreach_get(px)

        uv_data = [0.0] * (
            len(uv.data) * 2
        )

        uv.data.foreach_get(
            "uv",
            uv_data
        )

        total = 0.0
        count = len(uv.data)

        for i in range(count):

            u = uv_data[i * 2] % 1.0
            v = uv_data[i * 2 + 1] % 1.0

            x = min(int(u * (w - 1)), w - 1)
            y = min(int(v * (h - 1)), h - 1)

            total += px[
                (y * w + x) * 4 + 3
            ]

        return total / max(count, 1)

    except Exception:

        return 0.0


# ============================================================
# 11. REPARACION DE ROPA Y ACCESORIOS
# ============================================================

def apply_other(mat, img):

    if img is None:
        return False

    nt, bsdf = new_bsdf(mat)

    tex = nt.nodes.new(
        "ShaderNodeTexImage"
    )

    tex.image = img

    img.colorspace_settings.name = "sRGB"
    img.alpha_mode = "STRAIGHT"

    nt.links.new(
        tex.outputs["Color"],
        bsdf.inputs["Base Color"]
    )

    if alpha_cutout(img):

        nt.links.new(
            tex.outputs["Alpha"],
            bsdf.inputs["Alpha"]
        )

        alpha_mode(
            mat,
            "CLIP",
            0.4
        )

    else:

        alpha_mode(
            mat,
            "OPAQUE"
        )

    return True


# ============================================================
# 12. CLASIFICACION DE MATERIALES
# ============================================================

def kind_of(material_name, object_name):

    m = material_name
    o = object_name

    # Elementos que NO se deben modificar

    if (
        "eyelash" in m
        or "lash" in m
        or "eyelash" in o
    ):
        return "SKIP"

    if any(k in m for k in KILL_KEYS):
        return "SKIP"

    # Piel y ojos: responsabilidad del nuevo sistema

    if m.startswith("eye"):
        return "SKIP"

    if any(k in m for k in (
        "head",
        "face",
        "body",
        "torso",
        "skin",
    )):
        return "SKIP"

    # Pelo

    if (
        "hair" in m
        or "hair" in o
        or "cabello" in o
        or "pelo" in o
    ):
        return "HAIR"

    return "OTHER"


# ============================================================
# 13. ELIMINACION DE CAPAS SUPERPUESTAS
# ============================================================

def kill_cover_layers(meshes):

    """
    Elimina las caras correspondientes a los materiales
    de sombras, lágrimas y capas superpuestas.

    No reconstruye materiales ni modifica la piel.
    """

    total = 0

    for obj in meshes:

        me = obj.data

        idx = [
            i
            for i, mat in enumerate(me.materials)

            if mat and any(
                key in norm(mat.name)
                for key in KILL_KEYS
            )
        ]

        if not idx:
            continue

        bm = bmesh.new()

        bm.from_mesh(me)

        dead = [
            face
            for face in bm.faces
            if face.material_index in idx
        ]

        count = len(dead)

        if count:

            bmesh.ops.delete(
                bm,
                geom=dead,
                context="FACES"
            )

            bm.to_mesh(me)

            total += count

            print(
                f"[CAPAS] {obj.name}: "
                f"{count} caras eliminadas"
            )

        bm.free()

        me.update()

    print(
        f"[CAPAS] Total caras eliminadas: {total}"
    )


# ============================================================
# 14. BUSQUEDA DEL ARMATURE
# ============================================================

def get_armature():

    arms = [
        obj
        for obj in bpy.context.scene.objects
        if obj.type == "ARMATURE"
    ]

    if not arms:
        print("[ERROR] No hay armature")
        return None

    if CHARACTER:

        arm = next(
            (
                a for a in arms
                if a.name == CHARACTER
            ),
            None
        )

        if arm:
            return arm

        print(
            f"[AVISO] No se encontró {CHARACTER}, "
            "se seleccionará automáticamente"
        )

    return max(
        arms,
        key=lambda a: sum(
            c.type == "MESH"
            for c in a.children_recursive
        )
    )


# ============================================================
# 15. EJECUCION PRINCIPAL
# ============================================================

def run():

    arm = get_armature()

    if arm is None:
        return {}

    meshes = [
        obj
        for obj in arm.children_recursive
        if obj.type == "MESH"
    ]

    report = {

        "PELO": [],
        "OTROS": [],
        "OCULTOS": [],
        "SIN_TEXTURA": [],
        "SKIP": [],
        "ALERTAS": [],

    }

    rows = []

    print("\n====================================")
    print("REPARACION DE MATERIALES")
    print("====================================")

    print(
        "TEX_DIR:",
        TEX_DIR,
        "| Existe:",
        os.path.isdir(TEX_DIR)
    )

    print(
        "Imágenes Blend:",
        len(bpy.data.images)
    )

    # --------------------------------------------------------
    # A. OCULTAR OBJETOS COMPLETOS NO DESEADOS
    # --------------------------------------------------------

    for obj in meshes:

        name = obj.name.lower()

        if any(
            key in name
            for key in HIDE_OBJECT_KEYS
        ):

            if not DRY_RUN:

                obj.hide_render = True
                obj.hide_viewport = True
                obj.hide_set(True)

            report["OCULTOS"].append(
                obj.name
            )

    # --------------------------------------------------------
    # B. ELIMINAR CARAS DE CAPAS SUPERPUESTAS
    # --------------------------------------------------------

    if REMOVE_COVER_LAYERS and not DRY_RUN:

        kill_cover_layers(meshes)

    # --------------------------------------------------------
    # C. PROCESAR MATERIALES
    # --------------------------------------------------------

    for obj in meshes:

        if obj.hide_get():
            continue

        for mat in obj.data.materials:

            if mat is None:
                continue

            if mat.users == 0:
                continue

            m = norm(mat.name)

            kind = kind_of(
                m,
                obj.name.lower()
            )

            # Piel y ojos quedan intactos

            if kind == "SKIP":

                report["SKIP"].append(
                    f"{obj.name}/{mat.name}"
                )

                continue

            # Buscar textura

            img, source = resolve_tex(
                kind,
                m,
                mat
            )

            if img is None:

                report["SIN_TEXTURA"].append(
                    f"{obj.name}/{mat.name}"
                )

                rows.append((
                    mat.name,
                    kind,
                    "-",
                    source,
                    "NO TOCADO"
                ))

                continue

            # ------------------------------------------------
            # APLICACION
            # ------------------------------------------------

            if not DRY_RUN:

                if kind == "HAIR":

                    apply_hair(
                        mat,
                        img,
                        obj
                    )

                else:

                    apply_other(
                        mat,
                        img
                    )

                mat["REPAIRED_NON_SKIN_V1"] = True

            # ------------------------------------------------
            # INFORME
            # ------------------------------------------------

            tag = f"{obj.name}/{mat.name}"

            bucket = (
                "PELO"
                if kind == "HAIR"
                else "OTROS"
            )

            report[bucket].append(tag)

            rows.append((
                mat.name,
                kind,
                img.name,
                source,
                "APLICADO" if not DRY_RUN else "PENDIENTE"
            ))

    # --------------------------------------------------------
    # D. INFORME FINAL
    # --------------------------------------------------------

    print("\n")
    print(
        f"{'MATERIAL':32} "
        f"{'TIPO':8} "
        f"{'TEXTURA':35} "
        f"{'ORIGEN':12} ACCION"
    )

    for row in rows:

        print(
            f"{row[0]:32} "
            f"{row[1]:8} "
            f"{str(row[2]):35} "
            f"{row[3]:12} "
            f"{row[4]}"
        )

    print("\n========== RESUMEN ==========")

    for key, values in report.items():

        print(
            f"\n{key}: {len(values)}"
        )

        for value in values:
            print("   ", value)

    print("\nDRY_RUN =", DRY_RUN)

    # --------------------------------------------------------
    # E. GUARDAR COPIA
    # --------------------------------------------------------

    if not DRY_RUN and SAVE_COPY:

        os.makedirs(
            os.path.dirname(COPY_PATH),
            exist_ok=True
        )

        bpy.ops.wm.save_as_mainfile(
            filepath=COPY_PATH
        )

        print(
            "\n[GUARDADO]",
            COPY_PATH
        )

    return report


# ============================================================
# 16. EJECUTAR
# ============================================================

run()
