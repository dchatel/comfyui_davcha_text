from .nodes import TextExtension

WEB_DIRECTORY = './web'


async def comfy_entrypoint() -> TextExtension:
    return TextExtension()
