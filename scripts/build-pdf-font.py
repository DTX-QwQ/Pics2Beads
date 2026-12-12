"""Derive the static TrueType face for jsPDF from the local OFL web font.

Only needed when updating workbench-sc.woff2. Requires fonttools[woff].
"""
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

fonts = Path(__file__).resolve().parents[1] / "public" / "fonts"
font = TTFont(fonts / "workbench-sc.woff2", recalcTimestamp=False)
font.flavor = None
instantiateVariableFont(font, {"wght": 550}, inplace=True)
names = {
    1: "Bead Chart Sans", 3: "BeadChartSans-Regular", 4: "Bead Chart Sans",
    6: "BeadChartSans-Regular", 16: "Bead Chart Sans", 17: "Regular",
}
for record in font["name"].names:
    if record.nameID in names:
        record.string = names[record.nameID]
font.save(fonts / "chart-sc.ttf")
