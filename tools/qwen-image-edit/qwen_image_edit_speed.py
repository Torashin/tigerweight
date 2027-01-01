# Two changes that make Qwen-Image 2.1 Turbo edits quicker in ComfyUI, tested on an AMD card. Put this file in
# ComfyUI/custom_nodes. ComfyUI's own files stay as they came. See README.md beside it.
import torch.nn.functional as F
from comfy.text_encoders.qwen35 import Qwen35VisionPatchEmbed
from comfy_extras.nodes_qwen import TextEncodeQwenImage21


# 1. The text encoder first cuts the picture into tiles with a 3D convolution. Its step equals its tile size, so it is
# one matrix product per tile. The AMD driver took 16 s over the convolution (1 January 2027); the product gives the same.
def patch_embed(self, x):
    return F.linear(x.view(-1, self.proj.weight[0].numel()), self.proj.weight.to(x).flatten(1), self.proj.bias.to(x))


Qwen35VisionPatchEmbed.forward = patch_embed


# 2. ComfyUI's node reads the pictures again for the negative prompt, which the Turbo model ignores (its cfg is 1).
# This one hands the first reading back for both.
class FirstReadingOnly:
    def __init__(self, clip):
        self.clip, self.first = clip, None

    def tokenize(self, *args, **kwargs):
        return self.clip.tokenize(*args, **kwargs)

    def encode_from_tokens_scheduled(self, tokens):
        if self.first is None:
            self.first = self.clip.encode_from_tokens_scheduled(tokens)
        return self.first


class TextEncodeQwenImage21Turbo(TextEncodeQwenImage21):
    @classmethod
    def define_schema(cls):
        schema = super().define_schema()
        schema.node_id, schema.display_name = "TextEncodeQwenImage21Turbo", "Text Encode Qwen Image 2.1 (Turbo, cfg 1 only)"
        return schema

    @classmethod
    def execute(cls, clip, **inputs):
        return super().execute(FirstReadingOnly(clip), **inputs)


NODE_CLASS_MAPPINGS = {"TextEncodeQwenImage21Turbo": TextEncodeQwenImage21Turbo}
