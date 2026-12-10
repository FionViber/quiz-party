"""Generate the Quiz Party Windows icon without network or external assets."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parents[1] / "desktop" / "icon.ico"
SIZES = (16, 32, 48, 64, 128, 256)
FONT = Path(r"C:\Windows\Fonts\arialbd.ttf")

images = []
for size in SIZES:
    image = Image.new("RGBA", (size, size), (10, 10, 10, 255))
    draw = ImageDraw.Draw(image)
    font_size = max(12, round(size * 0.78))
    font = ImageFont.truetype(str(FONT), font_size)
    mark = "?"
    box = draw.textbbox((0, 0), mark, font=font, stroke_width=max(1, size // 32))
    x = (size - (box[2] - box[0])) // 2 - box[0]
    y = (size - (box[3] - box[1])) // 2 - box[1] - max(1, size // 20)
    draw.text((x, y), mark, font=font, fill=(255, 211, 48, 255), stroke_width=max(1, size // 32), stroke_fill=(255, 211, 48, 255))
    images.append(image)

OUT.parent.mkdir(parents=True, exist_ok=True)
images[-1].save(OUT, format="ICO", sizes=[(s, s) for s in SIZES], append_images=images[:-1])
print(OUT)
