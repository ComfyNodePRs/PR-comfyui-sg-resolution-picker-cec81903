from server import PromptServer
from aiohttp import web
from comfy.comfy_types import IO

ASPECT_RATIOS = [
    "1:1",
    "4:3", "3:4",
    "3:2", "2:3",
    "16:9", "9:16",
    "16:10", "10:16",
    "21:9", "9:21",
    "2:1", "1:2",
    "3:1", "1:3",
    "5:4", "4:5",
    "7:5", "5:7",
    "1.85:1", "2.39:1"
]

def parse_aspect_ratio(ar_str):
    try:
        if ":" in ar_str:
            parts = ar_str.split(":")
            return float(parts[0]) / float(parts[1])
        return float(ar_str)
    except:
        return 1.0

def snap_value(val, snap):
    if snap <= 1:
        return val
    return round(val / snap) * snap

def scale_to_megapixels(width, height, megapixels):
    if megapixels <= 0 or width == 0 or height == 0:
        return width, height
    target_area = megapixels * 1000000
    current_area = width * height
    scale = (target_area / current_area) ** 0.5
    return int(width * scale), int(height * scale)

def snap_resolution(width, height, snap):
    if snap <= 1 or height == 0:
        return width, height
    
    ratio = width / height
    if ratio == 0:
        return 0, snap_value(height, snap)

    # Snap width first
    snap_w = snap_value(width, snap)
    # Adjust height to maintain ratio and then snap it
    snap_h = snap_value(snap_w / ratio, snap)
    
    return int(snap_w), int(snap_h)

def apply_resolution_logic(width, height, snap, enable_snap, target_res, enable_target_res, aspect_ratio="1:1", enable_aspect_ratio=False):
    w, h = width, height
    
    if enable_aspect_ratio:
        ratio = parse_aspect_ratio(aspect_ratio)
        # Force height based on width and ratio
        h = int(w / ratio)
        
    if enable_target_res and target_res is not None:
        w, h = scale_to_megapixels(w, h, target_res)
    if enable_snap and snap is not None:
        w, h = snap_resolution(w, h, snap)
    return int(w), int(h)

@PromptServer.instance.routes.post("/sg/process-resolution")
async def api_process_resolution(request):
    json_data = await request.json()
    width = json_data.get("width")
    height = json_data.get("height")
    snap = json_data.get("snap")
    target_mp = json_data.get("target_mp")
    aspect_ratio = json_data.get("aspect_ratio", "1:1")
    do_scale = json_data.get("do_scale", False)
    do_snap = json_data.get("do_snap", False)
    do_ar = json_data.get("do_ar", False)
    
    if width is not None and height is not None:
        w, h = apply_resolution_logic(width, height, snap, do_snap, target_mp, do_scale, aspect_ratio, do_ar)
        return web.json_response({"width": w, "height": h})
    return web.Response(status=400)

class SG_ResolutionPicker:
    def __init__(self):
        pass
    
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "width": ("INT", {"default": 512, "min": 0, "max": 16384, "step": 1}),
                "height": ("INT", {"default": 512, "min": 0, "max": 16384, "step": 1}),
                "snap": ("INT", {"default": 64, "min": 1, "max": 1024, "step": 1}),
                "enable_snap": (IO.BOOLEAN, {"default": True}),
                "target_resolution": ("FLOAT", {"default": 1.0, "min": 0.001, "max": 256.0, "step": 0.001}),
                "enable_target_resolution": (IO.BOOLEAN, {"default": False}),
                "aspect_ratio": (ASPECT_RATIOS, {"default": "1:1"}),
                "enable_aspect_ratio": (IO.BOOLEAN, {"default": False}),
            },
            "optional": {
                "image": ("IMAGE",),
            }
        }

    RETURN_TYPES = ("INT", "INT")
    RETURN_NAMES = ("width", "height")
    FUNCTION = "get_resolution"
    CATEGORY = "SGNodes/Utilities"

    def get_resolution(self, width, height, snap, enable_snap, target_resolution, enable_target_resolution, aspect_ratio, enable_aspect_ratio, image=None):
        if image is not None:
            # image is [B, H, W, C]
            B, H, W, C = image.shape
            width, height = W, H

        return apply_resolution_logic(width, height, snap, enable_snap, target_resolution, enable_target_resolution, aspect_ratio, enable_aspect_ratio)

NODE_CLASS_MAPPINGS = {
    "SG_ResolutionPicker": SG_ResolutionPicker
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "SG_ResolutionPicker": "Resolution Picker"
}
