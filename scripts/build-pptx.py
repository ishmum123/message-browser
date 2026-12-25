#!/usr/bin/env python3
"""
Zero-dependency OOXML (.pptx) generator for:
"AI in Action: From Prompting to AI Agents" — 26 August 2026 (Full-Day 23 slides, 16:9).

Uses only Python standard library (zipfile, xml.etree.ElementTree, pathlib).
1280x720 design grid maps 1:1 to 12192000x6858000 EMU (9525 EMU per px).
"""

from __future__ import annotations

import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "presentation" / "assets"
OUTPUT_PPTX = ROOT / "presentation" / "AI-in-Action-Session.pptx"

EMU_PER_PX = 9525
SLIDE_W = 1280 * EMU_PER_PX  # 12192000
SLIDE_H = 720 * EMU_PER_PX   # 6858000

# Editorial Palette
BG_LIGHT = "F3EFE7"
BG_STONE = "E9E2D6"
CARD_LIGHT = "FAF8F4"
WHITE = "FFFFFF"
BORDER_LIGHT = "DFDAD0"
INK_LIGHT = "141517"
MUTED_LIGHT = "52565E"

BG_DARK = "0E1011"
CARD_DARK = "16191B"
CARD_DARK_ALT = "1D2124"
BORDER_DARK = "2A2E32"
INK_DARK = "F5F2EB"
MUTED_DARK = "A3A8AE"

EMERALD_LIGHT = "0F8B6D"
EMERALD_DARK = "22C58B"
EMERALD_TINT = "E3F1EC"
EMERALD_TINT_DARK = "132B23"
EMERALD_TEXT_DARK = "9AF0CD"

TERRACOTTA = "D96B27"
TERRACOTTA_DEEP = "C4581B"
TERRACOTTA_TINT = "FCEEE4"
TERRACOTTA_LIGHT = "F39B62"
TERRACOTTA_DARK_BG = "241913"
SOFT_CREAM = "F9E6C8"

FONT_SERIF = "Georgia"
FONT_SANS = "Helvetica Neue"
FONT_MONO = "Menlo"

HERO_IMAGES = [
    ("image1.jpg", ASSETS_DIR / "hero-title-full.jpg"),
    ("image2.jpg", ASSETS_DIR / "hero-morning-nostalgia.jpg"),
    ("image3.jpg", ASSETS_DIR / "hero-morning-work.jpg"),
    ("image4.jpg", ASSETS_DIR / "hero-ch1-computer.jpg"),
    ("image5.jpg", ASSETS_DIR / "hero-ch2-mcp.jpg"),
    ("image6.jpg", ASSETS_DIR / "hero-ch3-whatsapp.jpg"),
    ("image7.jpg", ASSETS_DIR / "hero-ch4-safety.jpg"),
]


def px(val: float) -> int:
    return int(round(val * EMU_PER_PX))


class SlideBuilder:
    def __init__(
        self,
        bg_hex: str,
        is_dark: bool,
        slide_num: int,
        total_slides: int,
        section: str,
        break_mode: bool = False,
    ):
        self.bg_hex = bg_hex
        self.is_dark = is_dark
        self.break_mode = break_mode
        self.slide_num = slide_num
        self.total_slides = total_slides
        self.section = section
        self.shapes: list[str] = []
        self.rels: list[tuple[str, str, str]] = [
            (
                "rId1",
                "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout",
                "../slideLayouts/slideLayout1.xml",
            )
        ]
        self._id = 10

    def next_id(self) -> int:
        self._id += 1
        return self._id

    def add_hero_image(self, media_filename: str, is_dark_scrim: bool) -> None:
        r_id = f"rId{len(self.rels) + 1}"
        self.rels.append(
            (
                r_id,
                "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
                f"../media/{media_filename}",
            )
        )
        sid = self.next_id()
        self.shapes.append(
            f"""
            <p:pic>
              <p:nvPicPr>
                <p:cNvPr id="{sid}" name="HeroImage"/>
                <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>
                <p:nvPr/>
              </p:nvPicPr>
              <p:blipFill>
                <a:blip r:embed="{r_id}"/>
                <a:stretch><a:fillRect/></a:stretch>
              </p:blipFill>
              <p:spPr>
                <a:xfrm>
                  <a:off x="0" y="0"/>
                  <a:ext cx="{SLIDE_W}" cy="{SLIDE_H}"/>
                </a:xfrm>
                <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
              </p:spPr>
            </p:pic>
            """
        )
        scrim_color = BG_DARK if is_dark_scrim else BG_LIGHT
        scrim_id = self.next_id()
        self.shapes.append(
            f"""
            <p:sp>
              <p:nvSpPr>
                <p:cNvPr id="{scrim_id}" name="HeroScrim"/>
                <p:cNvSpPr/>
                <p:nvPr/>
              </p:nvSpPr>
              <p:spPr>
                <a:xfrm>
                  <a:off x="0" y="0"/>
                  <a:ext cx="{px(1000)}" cy="{SLIDE_H}"/>
                </a:xfrm>
                <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                <a:gradFill flip="none" rotWithShape="1">
                  <a:gsLst>
                    <a:gs pos="0"><a:srgbClr val="{scrim_color}"><a:alpha val="97000"/></a:srgbClr></a:gs>
                    <a:gs pos="48000"><a:srgbClr val="{scrim_color}"><a:alpha val="89000"/></a:srgbClr></a:gs>
                    <a:gs pos="78000"><a:srgbClr val="{scrim_color}"><a:alpha val="22000"/></a:srgbClr></a:gs>
                    <a:gs pos="100000"><a:srgbClr val="{scrim_color}"><a:alpha val="0"/></a:srgbClr></a:gs>
                  </a:gsLst>
                  <a:lin ang="0" scaled="1"/>
                </a:gradFill>
                <a:ln><a:noFill/></a:ln>
              </p:spPr>
            </p:sp>
            """
        )

    def add_rect(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        fill: str | None = None,
        line: str | None = None,
        line_pt: float = 1.0,
        radius: int | None = None,
        geom: str = "rect",
        alpha: int | None = None,
        line_alpha: int | None = None,
    ) -> None:
        sid = self.next_id()
        if fill is None:
            fill_xml = "<a:noFill/>"
        else:
            alpha_xml = f'<a:alpha val="{alpha}"/>' if alpha is not None else ""
            fill_xml = f'<a:solidFill><a:srgbClr val="{fill}">{alpha_xml}</a:srgbClr></a:solidFill>'
        if line is None:
            ln_xml = "<a:ln><a:noFill/></a:ln>"
        else:
            ln_w = int(round(line_pt * 12700))
            la_xml = f'<a:alpha val="{line_alpha}"/>' if line_alpha is not None else ""
            ln_xml = f'<a:ln w="{ln_w}"><a:solidFill><a:srgbClr val="{line}">{la_xml}</a:srgbClr></a:solidFill></a:ln>'
        if radius is not None:
            geom_xml = f'<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val {radius}"/></a:avLst></a:prstGeom>'
        else:
            geom_xml = f'<a:prstGeom prst="{geom}"><a:avLst/></a:prstGeom>'

        self.shapes.append(
            f"""
            <p:sp>
              <p:nvSpPr>
                <p:cNvPr id="{sid}" name="Shape{sid}"/>
                <p:cNvSpPr/>
                <p:nvPr/>
              </p:nvSpPr>
              <p:spPr>
                <a:xfrm>
                  <a:off x="{px(x)}" y="{px(y)}"/>
                  <a:ext cx="{px(w)}" cy="{px(h)}"/>
                </a:xfrm>
                {geom_xml}
                {fill_xml}
                {ln_xml}
              </p:spPr>
            </p:sp>
            """
        )

    def add_textbox(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        paragraphs: list[dict],
        valign: str = "t",
        pad_x: float = 0,
        pad_y: float = 0,
    ) -> None:
        sid = self.next_id()
        p_xml_list = []
        for p in paragraphs:
            align = p.get("align", "l")
            spc_after = p.get("spc_after", 0)
            line_spc = p.get("line_spc", None)
            ppr_parts = []
            if line_spc is not None:
                ppr_parts.append(f'<a:lnSpc><a:spcPct val="{int(line_spc * 1000)}"/></a:lnSpc>')
            if spc_after:
                ppr_parts.append(f'<a:spcAft><a:spcPts val="{int(spc_after * 100)}"/></a:spcAft>')
            ppr = f'<a:pPr algn="{align}">{"".join(ppr_parts)}</a:pPr>'

            runs_xml = []
            for r in p["runs"]:
                text = escape(r["text"])
                sz = int(round(r.get("size", 16) * 100))
                color = r.get("color", INK_DARK if self.is_dark else INK_LIGHT)
                font = r.get("font", FONT_SANS)
                bold = ' b="1"' if r.get("bold") else ""
                italic = ' i="1"' if r.get("italic") else ""
                spc = f' spc="{int(r["track"])}"' if "track" in r else ""
                runs_xml.append(
                    f"""
                    <a:r>
                      <a:rPr lang="en-US" sz="{sz}"{bold}{italic}{spc} dirty="0">
                        <a:solidFill><a:srgbClr val="{color}"/></a:solidFill>
                        <a:latin typeface="{font}"/>
                        <a:ea typeface="{font}"/>
                        <a:cs typeface="{font}"/>
                      </a:rPr>
                      <a:t>{text}</a:t>
                    </a:r>
                    """
                )
            p_xml_list.append(f"<a:p>{ppr}{''.join(runs_xml)}</a:p>")

        l_ins = px(pad_x)
        t_ins = px(pad_y)
        self.shapes.append(
            f"""
            <p:sp>
              <p:nvSpPr>
                <p:cNvPr id="{sid}" name="Text{sid}"/>
                <p:cNvSpPr txBox="1"/>
                <p:nvPr/>
              </p:nvSpPr>
              <p:spPr>
                <a:xfrm>
                  <a:off x="{px(x)}" y="{px(y)}"/>
                  <a:ext cx="{px(w)}" cy="{px(h)}"/>
                </a:xfrm>
                <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                <a:noFill/>
                <a:ln><a:noFill/></a:ln>
              </p:spPr>
              <p:txBody>
                <a:bodyPr wrap="square" lIns="{l_ins}" tIns="{t_ins}" rIns="{l_ins}" bIns="{t_ins}" anchor="{valign}"/>
                <a:lstStyle/>
                {"".join(p_xml_list)}
              </p:txBody>
            </p:sp>
            """
        )

    def add_eyebrow(self, x: float, y: float, text: str, w: float = 820) -> None:
        if self.break_mode:
            accent = CARD_LIGHT
        else:
            accent = EMERALD_DARK if self.is_dark else EMERALD_LIGHT
        self.add_rect(x, y + 5, 7, 7, fill=accent, geom="ellipse")
        self.add_textbox(
            x + 16,
            y,
            w,
            24,
            [
                {
                    "runs": [
                        {
                            "text": text.upper(),
                            "size": 10.5,
                            "font": FONT_MONO,
                            "color": accent,
                            "bold": True,
                            "track": 140,
                        }
                    ]
                }
            ],
        )

    def add_footer(self) -> None:
        if self.break_mode:
            line_c = CARD_LIGHT
            line_alpha = 28000
            muted_c = "EBDED2" if self.bg_hex == TERRACOTTA_DEEP else "CFEAE2"
            ink_c = CARD_LIGHT
        else:
            line_c = BORDER_DARK if self.is_dark else BORDER_LIGHT
            line_alpha = None
            muted_c = MUTED_DARK if self.is_dark else MUTED_LIGHT
            ink_c = INK_DARK if self.is_dark else INK_LIGHT

        self.add_rect(72, 660, 1136, 1, fill=line_c, alpha=line_alpha)
        self.add_textbox(
            72,
            669,
            520,
            26,
            [
                {
                    "runs": [
                        {
                            "text": "AI IN ACTION  ·  26 AUG 2026",
                            "size": 9.5,
                            "font": FONT_MONO,
                            "color": muted_c,
                            "track": 110,
                        }
                    ]
                }
            ],
        )
        self.add_textbox(
            680,
            669,
            528,
            26,
            [
                {
                    "align": "r",
                    "runs": [
                        {
                            "text": f"{self.section.upper()}     ",
                            "size": 9.5,
                            "font": FONT_MONO,
                            "color": muted_c,
                            "track": 110,
                        },
                        {
                            "text": f"{self.slide_num:02d} / {self.total_slides:02d}",
                            "size": 9.5,
                            "font": FONT_MONO,
                            "color": ink_c,
                            "bold": True,
                            "track": 110,
                        },
                    ],
                }
            ],
        )

    def to_xml(self) -> str:
        return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg>
      <p:bgPr>
        <a:solidFill><a:srgbClr val="{self.bg_hex}"/></a:solidFill>
        <a:effectLst/>
      </p:bgPr>
    </p:bg>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
      {"".join(self.shapes)}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>
"""

    def rels_xml(self) -> str:
        items = "".join(
            f'<Relationship Id="{rid}" Type="{rtype}" Target="{target}"/>'
            for rid, rtype, target in self.rels
        )
        return (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f"{items}</Relationships>"
        )


def add_chapter_slide(
    slides: list[SlideBuilder],
    slide_num: int,
    total: int,
    media_name: str,
    chapter_num: str,
    eyebrow: str,
    title_runs: list[dict],
    subtitle: str,
    footer_section: str,
    title_size: float = 50,
    title_h: float = 170,
) -> None:
    s = SlideBuilder(BG_DARK, True, slide_num, total, footer_section)
    s.add_hero_image(media_name, is_dark_scrim=True)
    s.add_textbox(
        72,
        108,
        300,
        118,
        [{"runs": [{"text": chapter_num, "size": 82, "font": FONT_SERIF, "color": EMERALD_DARK}]}],
    )
    s.add_eyebrow(72, 238, eyebrow, 560)
    runs = []
    for r in title_runs:
        item = {"text": r["text"], "size": title_size, "font": FONT_SERIF, "color": r.get("color", INK_DARK)}
        if r.get("italic"):
            item["italic"] = True
        runs.append(item)
    s.add_textbox(72, 274, 610, title_h, [{"line_spc": 109, "runs": runs}])
    s.add_textbox(
        72,
        274 + title_h + 10,
        515,
        88,
        [{"line_spc": 140, "runs": [{"text": subtitle, "size": 15.5, "font": FONT_SANS, "color": MUTED_DARK}]}],
    )
    s.add_footer()
    slides.append(s)


def build_slides() -> list[SlideBuilder]:
    total = 23
    slides: list[SlideBuilder] = []

    # ------------------------------------------------------------------
    # SLIDE 01: TITLE (hero-title-full.jpg)
    # ------------------------------------------------------------------
    s1 = SlideBuilder(BG_LIGHT, False, 1, total, "From Prompting to AI Agents")
    s1.add_hero_image("image1.jpg", is_dark_scrim=False)
    s1.add_eyebrow(72, 138, "Full-Day Workshop · 26 August 2026", 560)
    s1.add_textbox(
        72,
        172,
        590,
        118,
        [
            {
                "line_spc": 104,
                "runs": [
                    {"text": "AI in ", "size": 72, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "action.", "size": 72, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                ],
            }
        ],
    )
    s1.add_textbox(
        72,
        294,
        520,
        104,
        [
            {
                "line_spc": 140,
                "runs": [
                    {
                        "text": "From Prompting to AI Agents — build a nostalgic game, a real work tool, and connected AI assistants safely on your own laptop.",
                        "size": 16.5,
                        "font": FONT_SANS,
                        "color": MUTED_LIGHT,
                    }
                ],
            }
        ],
    )
    s1.add_rect(72, 422, 68, 2.5, fill=EMERALD_LIGHT)
    s1.add_textbox(
        72,
        444,
        580,
        66,
        [
            {
                "spc_after": 6,
                "runs": [
                    {
                        "text": "Ishmum Jawad Khan & Alamin Mahmud",
                        "size": 14,
                        "font": FONT_SANS,
                        "color": INK_LIGHT,
                        "bold": True,
                    }
                ],
            },
            {
                "runs": [
                    {
                        "text": "26 AUGUST 2026  ·  09:00 – 16:30",
                        "size": 10.5,
                        "font": FONT_MONO,
                        "color": MUTED_LIGHT,
                        "track": 100,
                    }
                ]
            },
        ],
    )
    s1.add_footer()
    slides.append(s1)

    # ------------------------------------------------------------------
    # SLIDE 02: FULL-DAY ROADMAP
    # ------------------------------------------------------------------
    s2 = SlideBuilder(BG_LIGHT, False, 2, total, "Full-Day Roadmap")
    s2.add_eyebrow(72, 46, "09:00 – 16:30 · Full-Day Roadmap", 760)
    s2.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "Anything on your computer ", "size": 40, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "can be automated", "size": 40, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                ]
            }
        ],
    )
    rm_items = [
        ("01", "09:00", "Your AI Workspace", "Antigravity configured on your laptop beside Chrome, ready to turn plain English into real files and tools.", "OPENING & SETUP", False),
        ("02", "10:05", "A Childhood Memory", "A playable nostalgic mini-game or interactive keepsake website built live from your own memories.", "LIVE CREATIVE BUILD", False),
        ("03", "11:10", "A Real Work Tool", "Your choice of a polished PowerPoint work deck or a working, interactive tax calculator for your job.", "HANDS-ON WORK LAB", False),
        ("04", "14:15", "Connected AI", "Safe Gmail & WhatsApp automation with human approval — plus extendable browser skills for any site.", "MCP & /BROWSER SKILLS", True),
    ]
    for i, (num, tm, title, desc, tag, dark_card) in enumerate(rm_items):
        cx = 72 + i * (270 + 18)
        s2.add_rect(cx, 166, 270, 392, fill=INK_LIGHT if dark_card else CARD_LIGHT, line=EMERALD_DARK if dark_card else BORDER_LIGHT, line_pt=1.5 if dark_card else 1.0, radius=7500)
        s2.add_textbox(cx + 22, 186, 95, 54, [{"runs": [{"text": num, "size": 36, "font": FONT_SERIF, "color": EMERALD_DARK if dark_card else EMERALD_LIGHT}]}])
        s2.add_rect(cx + 186, 194, 62, 24, fill=EMERALD_TINT_DARK if dark_card else BG_STONE, radius=45000)
        s2.add_textbox(cx + 186, 199, 62, 18, [{"align": "ctr", "runs": [{"text": tm, "size": 9, "font": FONT_MONO, "color": EMERALD_TEXT_DARK if dark_card else MUTED_LIGHT, "bold": True}]}])
        s2.add_textbox(cx + 22, 254, 226, 74, [{"line_spc": 112, "runs": [{"text": title, "size": 22, "font": FONT_SERIF, "color": INK_DARK if dark_card else INK_LIGHT}]}])
        s2.add_textbox(cx + 22, 336, 226, 148, [{"line_spc": 138, "runs": [{"text": desc, "size": 12.2, "font": FONT_SANS, "color": MUTED_DARK if dark_card else MUTED_LIGHT}]}])
        s2.add_rect(cx + 22, 506, 226, 1, fill=BORDER_DARK if dark_card else BORDER_LIGHT)
        s2.add_textbox(cx + 22, 518, 226, 24, [{"runs": [{"text": tag, "size": 9.2, "font": FONT_MONO, "color": EMERALD_DARK if dark_card else EMERALD_LIGHT, "bold": True, "track": 80}]}])

    s2.add_rect(72, 578, 1136, 52, fill=BG_STONE, radius=14000)
    s2.add_textbox(
        96,
        593,
        1088,
        24,
        [
            {
                "runs": [
                    {"text": "09:00 ", "size": 10.5, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True},
                    {"text": "Welcome & Setup          ", "size": 10.5, "font": FONT_MONO, "color": INK_LIGHT},
                    {"text": "11:00 ", "size": 10.5, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True},
                    {"text": "Tea Break        ", "size": 10.5, "font": FONT_MONO, "color": INK_LIGHT},
                    {"text": "13:10 ", "size": 10.5, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True},
                    {"text": "Prayer Break & Lunch        ", "size": 10.5, "font": FONT_MONO, "color": INK_LIGHT},
                    {"text": "16:15 ", "size": 10.5, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True},
                    {"text": "Closing & Afternoon Snacks", "size": 10.5, "font": FONT_MONO, "color": INK_LIGHT},
                ]
            }
        ],
    )
    s2.add_footer()
    slides.append(s2)

    # ------------------------------------------------------------------
    # SLIDE 03: SETUP CHECK
    # ------------------------------------------------------------------
    s3 = SlideBuilder(BG_LIGHT, False, 3, total, "Workspace Setup")
    s3.add_eyebrow(72, 46, "09:00 – 10:05 · Opening & Setup Check", 760)
    s3.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "Setting up our ", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "AI workspace", "size": 42, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                ]
            }
        ],
    )
    setup_rows = [
        (
            "1",
            "Install Antigravity",
            [
                {"text": "Download & open Antigravity, sign in with your free Google account, and open a fresh workshop folder (", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
                {"text": "File → Open Folder", "size": 11.2, "font": FONT_MONO, "color": INK_LIGHT},
                {"text": ").", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
            ],
        ),
        (
            "2",
            "Add the Workshop Skill",
            [
                {"text": "Drop ", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
                {"text": "gmail-whatsapp-browser/SKILL.md", "size": 11, "font": FONT_MONO, "color": INK_LIGHT},
                {"text": " into ", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
                {"text": ".agents/skills/", "size": 11, "font": FONT_MONO, "color": INK_LIGHT},
                {"text": " (or ", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
                {"text": "~/.gemini/config/skills/", "size": 11, "font": FONT_MONO, "color": INK_LIGHT},
                {"text": ") so Antigravity already knows the smart playbooks.", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
            ],
        ),
        (
            "3",
            "Keep Chrome Ready",
            [
                {"text": "Open ", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
                {"text": "mail.google.com", "size": 11.2, "font": FONT_MONO, "color": INK_LIGHT},
                {"text": " and ", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
                {"text": "web.whatsapp.com", "size": 11.2, "font": FONT_MONO, "color": INK_LIGHT},
                {"text": " signed in normally (ready for the afternoon sessions).", "size": 12.2, "font": FONT_SANS, "color": MUTED_LIGHT},
            ],
        ),
    ]
    for i, (num, title, desc_runs) in enumerate(setup_rows):
        cy = 166 + i * 158
        s3.add_rect(72, cy, 622, 144, fill=CARD_LIGHT, line=BORDER_LIGHT, radius=9000)
        s3.add_rect(94, cy + 24, 38, 38, fill=INK_LIGHT, geom="ellipse")
        s3.add_textbox(94, cy + 28, 38, 30, [{"align": "ctr", "runs": [{"text": num, "size": 15, "font": FONT_SERIF, "color": WHITE}]}])
        s3.add_textbox(
            148,
            cy + 18,
            526,
            114,
            [
                {"spc_after": 5, "runs": [{"text": title, "size": 15.5, "font": FONT_SANS, "color": INK_LIGHT, "bold": True}]},
                {"line_spc": 135, "runs": desc_runs},
            ],
        )

    # Dark Launch Card on Right
    s3.add_rect(720, 166, 488, 460, fill=INK_LIGHT, line=EMERALD_DARK, line_pt=1.5, radius=7500)
    s3.add_textbox(748, 192, 432, 24, [{"runs": [{"text": "DO THIS NOW · 3 QUICK CHECKS", "size": 9.8, "font": FONT_MONO, "color": EMERALD_DARK, "bold": True, "track": 115}]}])
    s3.add_textbox(748, 218, 432, 48, [{"runs": [{"text": "Ready to build?", "size": 29, "font": FONT_SERIF, "color": INK_DARK}]}])
    checks = [
        ("1", [{"text": "Open Antigravity & sign in with your free account", "size": 12.2, "font": FONT_SANS, "color": INK_DARK, "bold": True}], 58),
        ("2", [{"text": "Open an empty workshop folder & drop in the skill file", "size": 12.2, "font": FONT_SANS, "color": INK_DARK, "bold": True}], 64),
        (
            "3",
            [
                {"text": "Send one test prompt: ", "size": 12.2, "font": FONT_SANS, "color": INK_DARK, "bold": True},
                {"text": "“Help me plan a 3-day trip to Cox’s Bazar”", "size": 12.2, "font": FONT_SANS, "color": EMERALD_TEXT_DARK, "italic": True},
            ],
            78,
        ),
    ]
    cy_chk = 282
    for num, chk_runs, ch_h in checks:
        s3.add_rect(748, cy_chk, 432, ch_h, fill=CARD_DARK_ALT, line=BORDER_DARK, radius=14000)
        s3.add_rect(764, cy_chk + 15, 24, 24, fill=EMERALD_TINT_DARK, geom="ellipse")
        s3.add_textbox(764, cy_chk + 18, 24, 18, [{"align": "ctr", "runs": [{"text": num, "size": 10, "font": FONT_MONO, "color": EMERALD_DARK, "bold": True}]}])
        s3.add_textbox(798, cy_chk + 12, 368, ch_h - 16, [{"line_spc": 132, "runs": chk_runs}])
        cy_chk += ch_h + 12

    s3.add_rect(748, 548, 432, 50, fill=EMERALD_TINT_DARK, line=EMERALD_DARK, line_pt=1.0, radius=14000)
    s3.add_textbox(768, 562, 392, 24, [{"runs": [{"text": "●   All three checked? Give us a thumbs-up!", "size": 11, "font": FONT_MONO, "color": EMERALD_TEXT_DARK, "bold": True}]}])
    s3.add_footer()
    slides.append(s3)

    # ------------------------------------------------------------------
    # SLIDE 04: CHAPTER 01 (hero-morning-nostalgia.jpg)
    # ------------------------------------------------------------------
    add_chapter_slide(
        slides,
        slide_num=4,
        total=total,
        media_name="image2.jpg",
        chapter_num="01",
        eyebrow="Chapter 01 · 10:05 – 11:00",
        title_runs=[
            {"text": "Beyond asking questions. Bring your ", "color": INK_DARK},
            {"text": "childhood memories", "color": EMERALD_DARK, "italic": True},
            {"text": " to life.", "color": INK_DARK},
        ],
        subtitle="Watch plain English turn into a playable game or interactive keepsake website in minutes.",
        footer_section="01 · Childhood Memories",
        title_size=44,
        title_h=196,
    )

    # ------------------------------------------------------------------
    # SLIDE 05: QUICK POLL
    # ------------------------------------------------------------------
    s5 = SlideBuilder(BG_LIGHT, False, 5, total, "01 · Quick Poll")
    s5.add_eyebrow(72, 46, "10:05 – 10:15 · Quick Poll", 760)
    s5.add_textbox(72, 78, 1000, 68, [{"runs": [{"text": "Raise your hand if you…", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT}]}])
    poll_cards = [
        (BG_STONE, INK_LIGHT, "01", "only ever asked AI for text, answers, or summaries", "POLL 01 · PROMPTING", BORDER_LIGHT),
        (EMERALD_LIGHT, WHITE, "02", "had an app or site idea without knowing how to code", "POLL 02 · BUILDING", None),
        (INK_LIGHT, INK_DARK, "03", "want to see a working game built live in 10 minutes", "POLL 03 · LIVE DEMO", None),
    ]
    for i, (bg, fg, num, prompt, foot, border) in enumerate(poll_cards):
        cx = 72 + i * (365 + 20)
        s5.add_rect(cx, 166, 365, 372, fill=bg, line=border, radius=7500)
        badge_bg = "DCD5C7" if i == 0 else ("269A7E" if i == 1 else "2E231D")
        badge_fg = INK_LIGHT if i == 0 else (WHITE if i == 1 else TERRACOTTA_LIGHT)
        s5.add_rect(cx + 28, 194, 46, 46, fill=badge_bg, radius=18000)
        s5.add_textbox(cx + 28, 203, 46, 30, [{"align": "ctr", "runs": [{"text": num, "size": 12.5, "font": FONT_MONO, "color": badge_fg, "bold": True}]}])
        s5.add_textbox(cx + 28, 266, 309, 190, [{"line_spc": 120, "runs": [{"text": prompt, "size": 26, "font": FONT_SERIF, "color": fg}]}])
        s5.add_textbox(cx + 28, 492, 309, 24, [{"runs": [{"text": foot, "size": 9.5, "font": FONT_MONO, "color": MUTED_LIGHT if i == 0 else ("D7F2E9" if i == 1 else MUTED_DARK), "track": 100}]}])

    s5.add_rect(72, 560, 1136, 70, fill=CARD_LIGHT, line=BORDER_LIGHT, radius=10000)
    s5.add_rect(72, 560, 5, 70, fill=EMERALD_LIGHT)
    s5.add_textbox(
        96,
        583,
        890,
        28,
        [
            {
                "runs": [
                    {"text": "The shift today: ", "size": 13, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                    {"text": "Instead of copy-pasting paragraphs, you describe what you want — and Antigravity builds the real thing.", "size": 13, "font": FONT_SANS, "color": INK_LIGHT},
                ]
            }
        ],
    )
    s5.add_rect(1018, 578, 168, 34, fill=BG_STONE, radius=45000)
    s5.add_textbox(1018, 586, 168, 20, [{"align": "ctr", "runs": [{"text": "ZERO CODE NEEDED", "size": 9, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 80}]}])
    s5.add_footer()
    slides.append(s5)

    # ------------------------------------------------------------------
    # SLIDE 06: LIVE BUILD — GAMES & FAMOUS WEBSITES
    # ------------------------------------------------------------------
    s6 = SlideBuilder(BG_DARK, True, 6, total, "01 · Live Build")
    s6.add_eyebrow(72, 46, "10:15 – 11:00 · Live Build — Games & Famous Websites", 820)
    s6.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "Pick a ", "size": 42, "font": FONT_SERIF, "color": INK_DARK},
                    {"text": "game", "size": 42, "font": FONT_SERIF, "color": EMERALD_DARK, "italic": True},
                    {"text": " or a ", "size": 42, "font": FONT_SERIF, "color": INK_DARK},
                    {"text": "famous site.", "size": 42, "font": FONT_SERIF, "color": EMERALD_DARK, "italic": True},
                    {"text": " We’ll build it live.", "size": 42, "font": FONT_SERIF, "color": INK_DARK},
                ]
            }
        ],
    )
    ideas = [
        (
            "TRACK 01 · NOSTALGIC ARCADE",
            "90s Arcade Mini-Game",
            "Classic Snake, Brick Breaker, or Space Defender with crisp pixel art, sound effects, and a live high-score board — built and played right in your browser.",
            "“Build a 90s handheld Snake game with keyboard controls.”",
            False,
        ),
        (
            "TRACK 02 · FAMILIAR WEBSITE UI",
            "Recreate a Famous Website",
            "Google, Amazon, Yahoo, or any site everyone already knows — rebuild its real layout live in minutes so anyone can see how everyday web apps work.",
            "“Build an Amazon-style store UI with search & live cart.”",
            True,
        ),
    ]
    for idx, (tag, title, desc, prompt, dark_alt) in enumerate(ideas):
        rx = 72 + idx * (558 + 20)
        ry = 168
        s6.add_rect(rx, ry, 558, 386, fill=CARD_DARK if dark_alt else CARD_LIGHT, line=EMERALD_DARK if dark_alt else None, line_pt=1.2 if dark_alt else 0, radius=8000)
        s6.add_textbox(rx + 32, ry + 28, 494, 24, [{"runs": [{"text": tag, "size": 10, "font": FONT_MONO, "color": EMERALD_DARK if dark_alt else EMERALD_LIGHT, "bold": True, "track": 110}]}])
        s6.add_textbox(rx + 32, ry + 58, 494, 54, [{"runs": [{"text": title, "size": 32, "font": FONT_SERIF, "color": INK_DARK if dark_alt else INK_LIGHT}]}])
        s6.add_textbox(rx + 32, ry + 124, 494, 148, [{"line_spc": 148, "runs": [{"text": desc, "size": 14.2, "font": FONT_SANS, "color": MUTED_DARK if dark_alt else MUTED_LIGHT}]}])
        s6.add_rect(rx + 32, ry + 310, 494, 44, fill=EMERALD_TINT_DARK if dark_alt else EMERALD_TINT, radius=14000)
        s6.add_textbox(rx + 46, ry + 321, 466, 24, [{"runs": [{"text": prompt, "size": 10.8, "font": FONT_MONO, "color": EMERALD_TEXT_DARK if dark_alt else EMERALD_LIGHT}]}])

    s6.add_rect(72, 574, 1136, 56, fill=EMERALD_TINT_DARK, line=EMERALD_DARK, line_pt=1.0, radius=12000)
    s6.add_textbox(
        94,
        591,
        920,
        26,
        [
            {
                "runs": [
                    {"text": "Some build games · some build sites — ", "size": 12.2, "font": FONT_SANS, "color": WHITE, "bold": True},
                    {"text": "splitting creative tracks lets everyone keep building comfortably inside free tiers.", "size": 12.2, "font": FONT_SANS, "color": "EAF7F1"},
                ]
            }
        ],
    )
    s6.add_textbox(1030, 592, 156, 22, [{"align": "r", "runs": [{"text": "FREE-TIER FRIENDLY", "size": 9, "font": FONT_MONO, "color": EMERALD_TEXT_DARK, "bold": True, "track": 80}]}])
    s6.add_footer()
    slides.append(s6)

    # ------------------------------------------------------------------
    # SLIDE 07: TEA BREAK (Full Bold Emerald)
    # ------------------------------------------------------------------
    s7 = SlideBuilder(EMERALD_LIGHT, True, 7, total, "Tea Break", break_mode=True)
    s7.add_rect(860, -100, 500, 500, fill=CARD_LIGHT, alpha=12000, line=CARD_LIGHT, line_pt=1.2, line_alpha=24000, geom="ellipse")
    s7.add_rect(1004, 68, 210, 210, fill=CARD_LIGHT, alpha=15000, geom="ellipse")
    s7.add_eyebrow(72, 200, "11:00 – 11:10 · Refreshment Break", 620)
    s7.add_textbox(
        72,
        238,
        820,
        130,
        [
            {
                "runs": [
                    {"text": "Tea ", "size": 84, "font": FONT_SERIF, "color": CARD_LIGHT},
                    {"text": "break.", "size": 84, "font": FONT_SERIF, "color": SOFT_CREAM, "italic": True},
                ]
            }
        ],
    )
    s7.add_rect(72, 386, 68, 2.5, fill=CARD_LIGHT, alpha=58000)
    s7.add_rect(72, 418, 200, 44, fill=CARD_LIGHT, radius=45000)
    s7.add_textbox(72, 429, 200, 24, [{"align": "ctr", "runs": [{"text": "BACK AT 11:10", "size": 11.5, "font": FONT_MONO, "color": INK_LIGHT, "bold": True, "track": 80}]}])
    s7.add_textbox(292, 426, 640, 32, [{"runs": [{"text": "Next: AI isn’t just for developers", "size": 16, "font": FONT_SANS, "color": CARD_LIGHT}]}])
    s7.add_footer()
    slides.append(s7)

    # ------------------------------------------------------------------
    # SLIDE 08: CHAPTER 02 (hero-morning-work.jpg)
    # ------------------------------------------------------------------
    add_chapter_slide(
        slides,
        slide_num=8,
        total=total,
        media_name="image3.jpg",
        chapter_num="02",
        eyebrow="Chapter 02 · 11:10 – 13:10",
        title_runs=[
            {"text": "AI isn’t ", "color": INK_DARK},
            {"text": "just", "color": EMERALD_DARK, "italic": True},
            {"text": " for developers.", "color": INK_DARK},
        ],
        subtitle="Turn everyday briefs, spreadsheets, and rules into finished presentations and real work tools.",
        footer_section="02 · Everyday Work",
        title_size=50,
        title_h=158,
    )

    # ------------------------------------------------------------------
    # SLIDE 09: ACROSS CAREERS (3x2)
    # ------------------------------------------------------------------
    s9 = SlideBuilder(BG_LIGHT, False, 9, total, "02 · Across Careers")
    s9.add_eyebrow(72, 46, "11:10 – 11:25 · Across Careers", 760)
    s9.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "Same AI. ", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "Six", "size": 42, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                    {"text": " different jobs.", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                ]
            }
        ],
    )
    careers = [
        ("01 · NUMBERS & COMPLIANCE", "Finance & Tax", "Interactive tax calculators, budget variance trackers, and clean monthly executive summaries.", False),
        ("02 · TEAMS & DELIVERY", "Management & Ops", "Board-ready slide decks, project trackers, and clear SOP checklists generated from raw meeting notes.", True),
        ("03 · CULTURE & HIRING", "HR & People", "Employee onboarding hubs, leave-policy helpers, and structured interview scorecards.", False),
        ("04 · LEARNING & CLARITY", "Teaching & Training", "Interactive classroom quizzes, visual concept explainers, and reusable grading rubrics.", True),
        ("05 · GROWTH & CLIENTS", "Sales & Marketing", "Tailored client pitch decks, instant ROI estimators, and crisp campaign landing pages.", False),
        ("06 · WEARING EVERY HAT", "Founders & Owners", "Branded invoice generators, client intake forms, and weekly investor update builders.", True),
    ]
    for idx, (kicker, title, desc, dark_c) in enumerate(careers):
        col = idx % 3
        row = idx // 3
        cx = 72 + col * (366 + 19)
        cy = 166 + row * (224 + 18)
        s9.add_rect(cx, cy, 366, 224, fill=INK_LIGHT if dark_c else CARD_LIGHT, line=None if dark_c else BORDER_LIGHT, radius=8000)
        s9.add_textbox(cx + 24, cy + 22, 318, 22, [{"runs": [{"text": kicker, "size": 9.5, "font": FONT_MONO, "color": EMERALD_DARK if dark_c else EMERALD_LIGHT, "bold": True, "track": 100}]}])
        s9.add_textbox(cx + 24, cy + 48, 318, 44, [{"runs": [{"text": title, "size": 24, "font": FONT_SERIF, "color": INK_DARK if dark_c else INK_LIGHT}]}])
        s9.add_textbox(cx + 24, cy + 106, 318, 96, [{"line_spc": 138, "runs": [{"text": desc, "size": 12.5, "font": FONT_SANS, "color": MUTED_DARK if dark_c else MUTED_LIGHT}]}])
    s9.add_footer()
    slides.append(s9)

    # ------------------------------------------------------------------
    # SLIDE 10: HANDS-ON LAB (Track A vs Track B + 4-Step Strip)
    # ------------------------------------------------------------------
    s10 = SlideBuilder(BG_LIGHT, False, 10, total, "02 · Hands-On Lab")
    s10.add_eyebrow(72, 46, "11:25 – 12:25 · Hands-On Lab", 760)
    s10.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "Pick ", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "one", "size": 42, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                    {"text": " real work tool to build", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                ]
            }
        ],
    )
    # Track A
    s10.add_rect(72, 166, 557, 366, fill=CARD_LIGHT, line=EMERALD_LIGHT, line_pt=2.0, radius=7500)
    s10.add_rect(100, 194, 210, 28, fill=EMERALD_TINT, radius=45000)
    s10.add_textbox(100, 200, 210, 18, [{"align": "ctr", "runs": [{"text": "TRACK A · PRESENTATIONS", "size": 9.5, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 90}]}])
    s10.add_textbox(100, 236, 500, 48, [{"runs": [{"text": "Work Presentation Deck", "size": 28, "font": FONT_SERIF, "color": INK_LIGHT}]}])
    s10.add_textbox(100, 290, 500, 84, [{"line_spc": 138, "runs": [{"text": "Turn a messy topic, report, or meeting brief into a clean, styled PowerPoint or browser deck you can actually present at work.", "size": 13, "font": FONT_SANS, "color": MUTED_LIGHT}]}])
    s10.add_rect(100, 404, 500, 98, fill=BG_STONE, radius=9000)
    s10.add_textbox(118, 420, 464, 70, [{"line_spc": 136, "runs": [{"text": "“Create a 6-slide quarterly review presentation for leadership with clean typography, 3 key metrics, and a printable PPTX file.”", "size": 12, "font": FONT_SANS, "color": INK_LIGHT, "italic": True}]}])

    # Track B
    s10.add_rect(651, 166, 557, 366, fill=INK_LIGHT, line=EMERALD_DARK, line_pt=1.5, radius=7500)
    s10.add_rect(679, 194, 206, 28, fill=EMERALD_TINT_DARK, radius=45000)
    s10.add_textbox(679, 200, 206, 18, [{"align": "ctr", "runs": [{"text": "TRACK B · PRACTICAL APP", "size": 9.5, "font": FONT_MONO, "color": EMERALD_TEXT_DARK, "bold": True, "track": 90}]}])
    s10.add_textbox(679, 236, 500, 48, [{"runs": [{"text": "Functional Tax Calculator", "size": 28, "font": FONT_SERIF, "color": INK_DARK}]}])
    s10.add_textbox(679, 290, 500, 84, [{"line_spc": 138, "runs": [{"text": "Build an interactive personal or business tax calculator with real income slabs, rebate inputs, and an instant monthly take-home breakdown.", "size": 13, "font": FONT_SANS, "color": MUTED_DARK}]}])
    s10.add_rect(679, 404, 500, 98, fill=CARD_DARK_ALT, line=BORDER_DARK, radius=9000)
    s10.add_textbox(697, 420, 464, 70, [{"line_spc": 136, "runs": [{"text": "“Build a clean single-page tax calculator with editable tax brackets, investment rebate slider, and downloadable summary.”", "size": 12, "font": FONT_SANS, "color": "D8DBD8", "italic": True}]}])

    # 4-Step Prompt Strip
    p_steps = [
        ("STEP 01", "State goal & output format"),
        ("STEP 02", "Give real rules & numbers"),
        ("STEP 03", "Describe look & audience"),
        ("STEP 04", "Open, test & ask for fixes"),
    ]
    for i, (st, lbl) in enumerate(p_steps):
        sx = 72 + i * (275 + 12)
        s10.add_rect(sx, 552, 275, 78, fill=BG_STONE, radius=11000)
        s10.add_textbox(
            sx + 16,
            564,
            243,
            54,
            [
                {"spc_after": 4, "runs": [{"text": st, "size": 9.5, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 100}]},
                {"runs": [{"text": lbl, "size": 12.5, "font": FONT_SANS, "color": INK_LIGHT, "bold": True}]},
            ],
        )
    s10.add_footer()
    slides.append(s10)

    # ------------------------------------------------------------------
    # SLIDE 11: FROM BUILDING TO PROBLEM-SOLVING + VOLUNTEER SHOWCASE
    # ------------------------------------------------------------------
    s11 = SlideBuilder(BG_LIGHT, False, 11, total, "02 · Polish & Showcase")
    s11.add_eyebrow(72, 46, "12:25 – 13:10 · From Building to Problem-Solving", 760)
    s11.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "First drafts are ", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "starting points", "size": 42, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                ]
            }
        ],
    )
    polishes = [
        ("01", "Test with real numbers", "Type an unusual salary, an edge-case deduction, or your real Q3 figures — never trust a formula until you check it.", "Ask: “Walk me through the math step by step.”"),
        ("02", "Fix one thing at a time", "Instead of rewriting everything, give crisp visual feedback: bigger headlines, fewer bullets, clearer labels, or mobile fit.", "Ask: “Cut slide 3 text in half and highlight the metric.”"),
        ("03", "Package it for Monday", "Export a shareable PowerPoint, PDF, or standalone HTML file so colleagues can open it without installing anything.", "Ask: “Save a clean printable version I can email.”"),
    ]
    for i, (num, title, desc, tip) in enumerate(polishes):
        cx = 72 + i * (365 + 20)
        s11.add_rect(cx, 166, 365, 344, fill=CARD_LIGHT, line=BORDER_LIGHT, radius=7500)
        s11.add_textbox(cx + 26, 188, 110, 56, [{"runs": [{"text": num, "size": 40, "font": FONT_SERIF, "color": EMERALD_LIGHT}]}])
        s11.add_textbox(cx + 26, 256, 313, 34, [{"runs": [{"text": title, "size": 16.5, "font": FONT_SANS, "color": INK_LIGHT, "bold": True}]}])
        s11.add_textbox(cx + 26, 296, 313, 128, [{"line_spc": 140, "runs": [{"text": desc, "size": 12.8, "font": FONT_SANS, "color": MUTED_LIGHT}]}])
        s11.add_rect(cx + 26, 446, 313, 1, fill=BORDER_LIGHT)
        s11.add_textbox(cx + 26, 458, 313, 38, [{"line_spc": 128, "runs": [{"text": tip, "size": 10, "font": FONT_MONO, "color": INK_LIGHT}]}])

    # Volunteer Showcase Callout
    s11.add_rect(72, 532, 1136, 98, fill=INK_LIGHT, radius=9000)
    s11.add_rect(72, 532, 6, 98, fill=TERRACOTTA)
    s11.add_textbox(
        102,
        550,
        560,
        66,
        [
            {"spc_after": 4, "runs": [{"text": "VOLUNTEER SHOWCASE · 12:45 – 13:10", "size": 9.8, "font": FONT_MONO, "color": TERRACOTTA_LIGHT, "bold": True, "track": 110}]},
            {"runs": [{"text": "Show what you built in 2 minutes", "size": 24, "font": FONT_SERIF, "color": INK_DARK}]},
        ],
    )
    s11.add_textbox(
        700,
        558,
        482,
        52,
        [{"align": "r", "line_spc": 135, "runs": [{"text": "Share your deck or tax calculator on the big screen — rough edges welcome, real progress celebrated.", "size": 12.5, "font": FONT_SANS, "color": MUTED_DARK}]}],
    )
    s11.add_footer()
    slides.append(s11)

    # ------------------------------------------------------------------
    # SLIDE 12: PRAYER BREAK & LUNCH (Warm Terracotta)
    # ------------------------------------------------------------------
    s12 = SlideBuilder(TERRACOTTA_DEEP, True, 12, total, "Prayer & Lunch", break_mode=True)
    s12.add_rect(860, -100, 500, 500, fill=CARD_LIGHT, alpha=12000, line=CARD_LIGHT, line_pt=1.2, line_alpha=24000, geom="ellipse")
    s12.add_rect(1004, 68, 210, 210, fill=CARD_LIGHT, alpha=15000, geom="ellipse")
    s12.add_eyebrow(72, 200, "13:10 – 14:15 · Midday Break", 620)
    s12.add_textbox(
        72,
        238,
        880,
        130,
        [
            {
                "runs": [
                    {"text": "Prayer break ", "size": 80, "font": FONT_SERIF, "color": CARD_LIGHT},
                    {"text": "& lunch.", "size": 80, "font": FONT_SERIF, "color": SOFT_CREAM, "italic": True},
                ]
            }
        ],
    )
    s12.add_rect(72, 386, 68, 2.5, fill=CARD_LIGHT, alpha=58000)
    s12.add_rect(72, 418, 200, 44, fill=CARD_LIGHT, radius=45000)
    s12.add_textbox(72, 429, 200, 24, [{"align": "ctr", "runs": [{"text": "BACK AT 14:15", "size": 11.5, "font": FONT_MONO, "color": INK_LIGHT, "bold": True, "track": 80}]}])
    s12.add_textbox(292, 426, 860, 32, [{"runs": [{"text": "Afternoon: You called the AI all morning — can AI call you?", "size": 16, "font": FONT_SANS, "color": CARD_LIGHT}]}])
    s12.add_footer()
    slides.append(s12)

    # ------------------------------------------------------------------
    # SLIDE 13: CHAPTER 03 (hero-ch1-computer.jpg)
    # ------------------------------------------------------------------
    add_chapter_slide(
        slides,
        slide_num=13,
        total=total,
        media_name="image4.jpg",
        chapter_num="03",
        eyebrow="Chapter 03 · 14:15 – 14:30",
        title_runs=[
            {"text": "You called the AI. ", "color": INK_DARK},
            {"text": "Can AI call you?", "color": EMERALD_DARK, "italic": True},
        ],
        subtitle="Can AI actually use your computer — read your emails, prepare replies, and reach out for you on WhatsApp?",
        footer_section="03 · Computer Use",
        title_size=50,
        title_h=164,
    )

    # ------------------------------------------------------------------
    # SLIDE 14: WHY SKILLS UNLOCK THE FREE TIER
    # ------------------------------------------------------------------
    s14 = SlideBuilder(BG_LIGHT, False, 14, total, "03 · Skills & Free Tier")
    s14.add_eyebrow(72, 46, "14:15 – 14:30 · Why Skills Matter", 800)
    s14.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "The right ", "size": 39, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "skills", "size": 39, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                    {"text": " unlock paid-level work on the ", "size": 39, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "free tier", "size": 39, "font": FONT_SERIF, "color": TERRACOTTA, "italic": True},
                ]
            }
        ],
    )
    # Left panel (Without skills)
    s14.add_rect(72, 166, 557, 368, fill=INK_LIGHT, radius=7500)
    s14.add_textbox(102, 194, 497, 24, [{"runs": [{"text": "WITHOUT SKILLS · BLIND TRIAL & ERROR", "size": 10, "font": FONT_MONO, "color": TERRACOTTA_LIGHT, "bold": True, "track": 110}]}])
    s14.add_textbox(102, 226, 497, 74, [{"runs": [{"text": "Paid-tier cost", "size": 44, "font": FONT_SERIF, "color": TERRACOTTA_LIGHT}]}])
    s14.add_textbox(102, 304, 497, 24, [{"runs": [{"text": "SLOW GUESSWORK ON EVERY TASK", "size": 10.5, "font": FONT_MONO, "color": MUTED_DARK, "track": 100}]}])
    old_pts = [
        "×   Takes repeated screenshots and guesses where to click",
        "×   Hits free daily limits fast, pushing people toward paid plans",
        "×   Re-learns Gmail or WhatsApp from scratch every single time",
    ]
    s14.add_textbox(
        102,
        352,
        497,
        160,
        [{"spc_after": 11, "line_spc": 130, "runs": [{"text": pt, "size": 13.2, "font": FONT_SANS, "color": "D2D5D9"}]} for pt in old_pts],
    )

    # Right panel (With reusable skills)
    s14.add_rect(651, 166, 557, 368, fill=CARD_LIGHT, line=EMERALD_LIGHT, line_pt=2.0, radius=7500)
    s14.add_textbox(681, 194, 497, 24, [{"runs": [{"text": "WITH REUSABLE SKILLS · SMART PLAYBOOKS", "size": 10, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 110}]}])
    s14.add_textbox(681, 226, 497, 74, [{"runs": [{"text": "Free-tier ready", "size": 44, "font": FONT_SERIF, "color": EMERALD_LIGHT}]}])
    s14.add_textbox(681, 304, 497, 24, [{"runs": [{"text": "ONE PLAYBOOK · WORKS EVERY TIME", "size": 10.5, "font": FONT_MONO, "color": MUTED_LIGHT, "track": 100}]}])
    new_pts = [
        "✓   AI already knows the exact steps for Gmail, WhatsApp & work apps",
        "✓   Does far more on your free tier at a fraction of the cost",
        "✓   Runs 100% locally inside your signed-in Chrome tabs",
    ]
    s14.add_textbox(
        681,
        352,
        497,
        160,
        [{"spc_after": 11, "line_spc": 130, "runs": [{"text": pt, "size": 13.2, "font": FONT_SANS, "color": INK_LIGHT}]} for pt in new_pts],
    )

    # Bottom Callout
    s14.add_rect(72, 554, 1136, 76, fill=BG_STONE, radius=10000)
    s14.add_rect(72, 554, 5, 76, fill=EMERALD_LIGHT)
    s14.add_textbox(
        96,
        568,
        870,
        48,
        [
            {
                "line_spc": 132,
                "runs": [
                    {"text": "The free-tier secret: ", "size": 12.8, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                    {"text": "Teach Antigravity a workflow once as a reusable ", "size": 12.8, "font": FONT_SANS, "color": INK_LIGHT},
                    {"text": "Skill", "size": 12.8, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                    {"text": " (or plug in a ready-made ", "size": 12.8, "font": FONT_SANS, "color": INK_LIGHT},
                    {"text": "MCP tool", "size": 12.8, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                    {"text": ") — and get paid-tier results without upgrading.", "size": 12.8, "font": FONT_SANS, "color": INK_LIGHT},
                ],
            }
        ],
    )
    s14.add_rect(1012, 575, 174, 34, fill=CARD_LIGHT, line=BORDER_LIGHT, radius=45000)
    s14.add_textbox(1012, 583, 174, 20, [{"align": "ctr", "runs": [{"text": "SKILLS & MCP", "size": 8.8, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 60}]}])
    s14.add_footer()
    slides.append(s14)

    # ------------------------------------------------------------------
    # SLIDE 15: CHAPTER 04 (hero-ch2-mcp.jpg)
    # ------------------------------------------------------------------
    add_chapter_slide(
        slides,
        slide_num=15,
        total=total,
        media_name="image5.jpg",
        chapter_num="04",
        eyebrow="Chapter 04 · 14:30 – 15:05",
        title_runs=[
            {"text": "Connecting AI to your ", "color": INK_DARK},
            {"text": "everyday tools", "color": EMERALD_DARK, "italic": True},
        ],
        subtitle="Think of MCP as USB-C for AI — one private plug between Antigravity and Chrome, with zero coding.",
        footer_section="04 · MCP & Gmail",
        title_size=50,
        title_h=164,
    )

    # ------------------------------------------------------------------
    # SLIDE 16: 2-MINUTE CONNECT SETUP
    # ------------------------------------------------------------------
    s16 = SlideBuilder(BG_LIGHT, False, 16, total, "04 · 2-Minute Setup")
    s16.add_eyebrow(72, 46, "14:30 – 15:05 · 2-Minute Connect Setup", 760)
    s16.add_textbox(
        72,
        78,
        1120,
        64,
        [
            {
                "runs": [
                    {"text": "Connect Chrome in ", "size": 38, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "three quick steps", "size": 38, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                ]
            }
        ],
    )

    # Left Card: Path A (Alabaster with Emerald top border)
    s16.add_rect(72, 158, 557, 392, fill=CARD_LIGHT, line=BORDER_LIGHT, line_pt=1.0, radius=7500)
    s16.add_rect(72, 158, 557, 6, fill=EMERALD_LIGHT)
    s16.add_rect(98, 182, 294, 24, fill=EMERALD_TINT, radius=45000)
    s16.add_textbox(98, 187, 294, 16, [{"align": "ctr", "runs": [{"text": "PATH A · RECOMMENDED FOR EVERYONE", "size": 8.8, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 75}]}])
    s16.add_textbox(98, 214, 505, 40, [{"runs": [{"text": "Chrome Remote Debugging + Skill", "size": 21.5, "font": FONT_SERIF, "color": INK_LIGHT}]}])
    s16.add_textbox(98, 256, 505, 24, [{"runs": [{"text": "Zero extension install · Works on Gmail, WhatsApp & any website", "size": 11.8, "font": FONT_SANS, "color": MUTED_LIGHT, "italic": True}]}])

    path_a_steps = [
        (
            "1",
            [
                {"text": "Open ", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT},
                {"text": "chrome://inspect/#remote-debugging", "size": 10.6, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True},
                {"text": " in Chrome → toggle ", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT},
                {"text": "Remote Debugging", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                {"text": " ON", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT},
            ],
            76,
        ),
        (
            "2",
            [
                {"text": "Click ", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT},
                {"text": "Allow", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                {"text": " when Chrome asks ", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT},
                {"text": "“Allow remote debugging?”", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT, "italic": True},
            ],
            64,
        ),
        (
            "3",
            [
                {"text": "Keep Gmail / WhatsApp open and start with ", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT},
                {"text": "/browser", "size": 11, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True},
                {"text": " in Antigravity!", "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT},
            ],
            66,
        ),
    ]
    sy_a = 294
    for num, step_runs, sh in path_a_steps:
        s16.add_rect(98, sy_a, 505, sh, fill=BG_LIGHT, line=BORDER_LIGHT, radius=11000)
        s16.add_rect(112, sy_a + 14, 24, 24, fill=EMERALD_LIGHT, geom="ellipse")
        s16.add_textbox(112, sy_a + 17, 24, 18, [{"align": "ctr", "runs": [{"text": num, "size": 9.8, "font": FONT_MONO, "color": WHITE, "bold": True}]}])
        s16.add_textbox(146, sy_a + 11, 444, sh - 16, [{"line_spc": 134, "runs": step_runs}])
        sy_a += sh + 10

    # Right Card: Path B (Dark Obsidian with Bright Emerald top border)
    s16.add_rect(651, 158, 557, 392, fill=INK_LIGHT, line=BORDER_DARK, line_pt=1.0, radius=7500)
    s16.add_rect(651, 158, 557, 6, fill=EMERALD_DARK)
    s16.add_rect(677, 182, 266, 24, fill=EMERALD_TINT_DARK, radius=45000)
    s16.add_textbox(677, 187, 266, 16, [{"align": "ctr", "runs": [{"text": "PATH B · OPTIONAL MCP EXTENSION", "size": 8.8, "font": FONT_MONO, "color": EMERALD_TEXT_DARK, "bold": True, "track": 75}]}])
    s16.add_textbox(677, 214, 505, 40, [{"runs": [{"text": "Message Browser Extension", "size": 21.5, "font": FONT_SERIF, "color": INK_DARK}]}])
    s16.add_textbox(677, 256, 505, 24, [{"runs": [{"text": "Adds visual Side Panel approval cards & 1-click Web Chat copy", "size": 11.8, "font": FONT_SANS, "color": MUTED_DARK, "italic": True}]}])

    path_b_steps = [
        (
            "1",
            [
                {"text": "Double-click ", "size": 11.8, "font": FONT_SANS, "color": "E8E5DE"},
                {"text": "Install-Mac.command", "size": 10.6, "font": FONT_MONO, "color": EMERALD_TEXT_DARK},
                {"text": " or ", "size": 11.8, "font": FONT_SANS, "color": "E8E5DE"},
                {"text": "Install-Windows.bat", "size": 10.6, "font": FONT_MONO, "color": EMERALD_TEXT_DARK},
            ],
            76,
        ),
        (
            "2",
            [
                {"text": "Chrome → ", "size": 11.8, "font": FONT_SANS, "color": "E8E5DE"},
                {"text": "chrome://extensions", "size": 10.6, "font": FONT_MONO, "color": EMERALD_TEXT_DARK},
                {"text": " → Developer mode → ", "size": 11.8, "font": FONT_SANS, "color": "E8E5DE"},
                {"text": "Load unpacked", "size": 11.8, "font": FONT_SANS, "color": WHITE, "bold": True},
                {"text": " (", "size": 11.8, "font": FONT_SANS, "color": "E8E5DE"},
                {"text": "extension", "size": 10.6, "font": FONT_MONO, "color": EMERALD_TEXT_DARK},
                {"text": ")", "size": 11.8, "font": FONT_SANS, "color": "E8E5DE"},
            ],
            64,
        ),
        (
            "3",
            [
                {"text": "Restart Antigravity → look for the green ", "size": 11.8, "font": FONT_SANS, "color": "E8E5DE"},
                {"text": "Connected to AI ✓", "size": 11.8, "font": FONT_SANS, "color": EMERALD_DARK, "bold": True},
                {"text": " badge!", "size": 11.8, "font": FONT_SANS, "color": "E8E5DE"},
            ],
            66,
        ),
    ]
    sy_b = 294
    for num, step_runs, sh in path_b_steps:
        s16.add_rect(677, sy_b, 505, sh, fill=CARD_DARK_ALT, line=BORDER_DARK, radius=11000)
        s16.add_rect(691, sy_b + 14, 24, 24, fill=EMERALD_TINT_DARK, geom="ellipse")
        s16.add_textbox(691, sy_b + 17, 24, 18, [{"align": "ctr", "runs": [{"text": num, "size": 9.8, "font": FONT_MONO, "color": EMERALD_DARK, "bold": True}]}])
        s16.add_textbox(725, sy_b + 11, 444, sh - 16, [{"line_spc": 134, "runs": step_runs}])
        sy_b += sh + 10

    # Bottom Tip Strip
    s16.add_rect(72, 568, 1136, 62, fill=BG_STONE, radius=10000)
    s16.add_rect(72, 568, 5, 62, fill=EMERALD_LIGHT)
    s16.add_textbox(
        96,
        588,
        880,
        26,
        [
            {
                "runs": [
                    {"text": "Both paths run 100% locally on your laptop", "size": 12.8, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                    {"text": " — no passwords shared, no cloud middleman.", "size": 12.8, "font": FONT_SANS, "color": INK_LIGHT},
                ]
            }
        ],
    )
    s16.add_rect(1002, 582, 184, 34, fill=CARD_LIGHT, line=BORDER_LIGHT, radius=45000)
    s16.add_textbox(1002, 590, 184, 20, [{"align": "ctr", "runs": [{"text": "100% LOCAL · PRIVATE", "size": 8.6, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 55}]}])
    s16.add_footer()
    slides.append(s16)

    # ------------------------------------------------------------------
    # SLIDE 17: LIVE GMAIL DEMO (3-Node Arch Strip + 2 Live Prompts)
    # ------------------------------------------------------------------
    s17_g = SlideBuilder(BG_LIGHT, False, 17, total, "04 · Live Gmail Demo")
    s17_g.add_eyebrow(72, 46, "14:30 – 15:05 · Live Gmail Demo", 760)
    s17_g.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "Ten unread emails in ", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "five seconds", "size": 42, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                ]
            }
        ],
    )

    # Top 3-Node Arch Strip
    s17_g.add_rect(72, 164, 1136, 120, fill=CARD_LIGHT, line=BORDER_LIGHT, radius=9000)
    s17_g.add_textbox(
        98,
        180,
        295,
        88,
        [
            {"spc_after": 3, "runs": [{"text": "YOUR AI ASSISTANT", "size": 9.2, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 100}]},
            {"spc_after": 3, "runs": [{"text": "Antigravity", "size": 22, "font": FONT_SERIF, "color": INK_LIGHT}]},
            {"runs": [{"text": "Understands plain English", "size": 11.5, "font": FONT_SANS, "color": MUTED_LIGHT}]},
        ],
    )
    s17_g.add_textbox(402, 206, 46, 36, [{"align": "ctr", "runs": [{"text": "→", "size": 22, "font": FONT_SANS, "color": EMERALD_LIGHT, "bold": True}]}])
    s17_g.add_rect(456, 178, 356, 92, fill=INK_LIGHT, line=EMERALD_DARK, line_pt=1.5, radius=10000)
    s17_g.add_textbox(
        476,
        188,
        316,
        76,
        [
            {"spc_after": 2, "runs": [{"text": "MCP · 100% LOCALHOST", "size": 9, "font": FONT_MONO, "color": EMERALD_DARK, "bold": True, "track": 100}]},
            {"spc_after": 2, "runs": [{"text": "Local Bridge / Skill", "size": 21, "font": FONT_SERIF, "color": INK_DARK}]},
            {"runs": [{"text": "No passwords · No cloud DB", "size": 11, "font": FONT_SANS, "color": MUTED_DARK}]},
        ],
    )
    s17_g.add_textbox(820, 206, 46, 36, [{"align": "ctr", "runs": [{"text": "→", "size": 22, "font": FONT_SANS, "color": EMERALD_LIGHT, "bold": True}]}])
    s17_g.add_textbox(
        878,
        180,
        304,
        88,
        [
            {"spc_after": 3, "runs": [{"text": "YOUR SIGNED-IN TABS", "size": 9.2, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 100}]},
            {"spc_after": 3, "runs": [{"text": "Chrome", "size": 22, "font": FONT_SERIF, "color": INK_LIGHT}]},
            {"runs": [{"text": "Gmail & WhatsApp Web", "size": 11.5, "font": FONT_SANS, "color": MUTED_LIGHT}]},
        ],
    )

    # Bottom 2 Gmail Live Demo Prompt Cards
    gmail_demos = [
        (
            "LIVE PROMPT 01 · MORNING TRIAGE",
            "“Check my unread Gmail messages and group them into Urgent, Needs Reply, and FYI.”",
            "Turns a noisy inbox into a calm, prioritized 3-part briefing in seconds.",
            ["Free-tier friendly", "Exact senders & times", "Zero screenshots"],
            False,
        ),
        (
            "LIVE PROMPT 02 · SMART DRAFTING",
            "“Open the cancelled meeting email and draft a warm, concise reply.”",
            "Reads full thread context and saves a ready-to-review draft directly in Gmail.",
            ["Drafts in Gmail", "Matches your tone", "Never sends unasked"],
            True,
        ),
    ]
    for i, (label, quote, sub, pills, dark_c) in enumerate(gmail_demos):
        cx = 72 + i * (557 + 22)
        s17_g.add_rect(cx, 304, 557, 328, fill=INK_LIGHT if dark_c else CARD_LIGHT, line=None if dark_c else BORDER_LIGHT, radius=7500)
        s17_g.add_textbox(cx + 28, 328, 500, 22, [{"runs": [{"text": label, "size": 9.8, "font": FONT_MONO, "color": EMERALD_DARK if dark_c else EMERALD_LIGHT, "bold": True, "track": 110}]}])
        s17_g.add_textbox(cx + 28, 360, 500, 152, [{"line_spc": 120, "runs": [{"text": quote, "size": 24, "font": FONT_SERIF, "color": INK_DARK if dark_c else INK_LIGHT}]}])
        s17_g.add_textbox(cx + 28, 520, 500, 38, [{"line_spc": 130, "runs": [{"text": sub, "size": 12, "font": FONT_SANS, "color": MUTED_DARK if dark_c else MUTED_LIGHT}]}])
        px_cur = cx + 28
        for pill in pills:
            pw = max(124, len(pill) * 7.6 + 24)
            s17_g.add_rect(px_cur, 574, pw, 32, fill=EMERALD_TINT_DARK if dark_c else EMERALD_TINT, line=EMERALD_DARK if dark_c else None, line_pt=0.8 if dark_c else 0, radius=45000)
            s17_g.add_textbox(px_cur, 581, pw, 20, [{"align": "ctr", "runs": [{"text": pill, "size": 9.2, "font": FONT_MONO, "color": EMERALD_TEXT_DARK if dark_c else EMERALD_LIGHT}]}])
            px_cur += pw + 8

    s17_g.add_footer()
    slides.append(s17_g)

    # ------------------------------------------------------------------
    # SLIDE 18: HUMAN-IN-THE-LOOP SAFETY (APPROVAL MOCKUP + 3 MODES)
    # ------------------------------------------------------------------
    s18 = SlideBuilder(BG_LIGHT, False, 18, total, "04 · Approval & Controls")
    s18.add_eyebrow(72, 46, "14:30 – 15:05 · Human-in-the-Loop Safety", 720)
    s18.add_textbox(
        72,
        78,
        1120,
        68,
        [
            {
                "runs": [
                    {"text": "AI drafts the work. ", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "You", "size": 42, "font": FONT_SERIF, "color": TERRACOTTA, "italic": True},
                    {"text": " press send.", "size": 42, "font": FONT_SERIF, "color": INK_LIGHT},
                ]
            }
        ],
    )

    modes = [
        ("Ask before sending", "DEFAULT", EMERALD_TINT, EMERALD_LIGHT, True,
         "Reads and drafts freely, then pauses on the approval card for your click before any message goes out."),
        ("Drafts only", "EXTRA CAUTIOUS", BG_STONE, INK_LIGHT, False,
         "Never sends directly — every email or WhatsApp reply stays saved as a draft for manual review."),
        ("Send automatically", "OPT-IN ONLY", TERRACOTTA_TINT, TERRACOTTA, False,
         "Instant execution only when you turn it on — paired with a 1-click Pause AI kill switch anytime."),
    ]
    for i, (title, badge, bbg, bfg, rec, desc) in enumerate(modes):
        cy = 180 + i * 150
        s18.add_rect(72, cy, 485, 134, fill=WHITE if rec else CARD_LIGHT, line=EMERALD_LIGHT if rec else BORDER_LIGHT, line_pt=2.0 if rec else 1.0, radius=9500)
        s18.add_textbox(94, cy + 16, 290, 30, [{"runs": [{"text": title, "size": 14.5, "font": FONT_SANS, "color": INK_LIGHT, "bold": True}]}])
        bw = max(92, len(badge) * 7.8 + 20)
        s18.add_rect(535 - bw, cy + 16, bw, 24, fill=bbg, radius=45000)
        s18.add_textbox(535 - bw, cy + 20, bw, 18, [{"align": "ctr", "runs": [{"text": badge, "size": 8.5, "font": FONT_MONO, "color": bfg, "bold": True}]}])
        s18.add_textbox(94, cy + 52, 440, 72, [{"line_spc": 135, "runs": [{"text": desc, "size": 12, "font": FONT_SANS, "color": MUTED_LIGHT}]}])

    sx, sy, sw, sh = 595, 180, 613, 434
    s18.add_rect(sx, sy, sw, sh, fill=WHITE, line="C8C4BC", line_pt=1.2, radius=6500)
    s18.add_rect(sx + 1, sy + 1, sw - 2, 48, fill="F7F6F2", line=BORDER_LIGHT, line_pt=0.8)
    s18.add_rect(sx + 20, sy + 13, 24, 24, fill=EMERALD_LIGHT, radius=22000)
    s18.add_textbox(sx + 20, sy + 16, 24, 20, [{"align": "ctr", "runs": [{"text": "M", "size": 10.5, "font": FONT_SANS, "color": WHITE, "bold": True}]}])
    s18.add_textbox(sx + 54, sy + 16, 300, 24, [{"runs": [{"text": "Message Browser · Side Panel", "size": 11.5, "font": FONT_SANS, "color": INK_LIGHT, "bold": True}]}])
    s18.add_textbox(sx + 468, sy + 17, 125, 22, [{"align": "r", "runs": [{"text": "● Connected", "size": 10, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True}]}])

    ax, ay, aw, ah = sx + 22, sy + 68, sw - 44, 344
    s18.add_rect(ax, ay, aw, ah, fill=WHITE, line="E59A54", line_pt=1.8, radius=7500)
    s18.add_rect(ax + 20, ay + 18, 236, 28, fill="FFF3E8", radius=45000)
    s18.add_textbox(ax + 32, ay + 23, 214, 20, [{"runs": [{"text": "●  Gmail · Waiting for your OK", "size": 10.5, "font": FONT_SANS, "color": "B95015", "bold": True}]}])
    s18.add_textbox(ax + aw - 105, ay + 23, 85, 20, [{"align": "r", "runs": [{"text": "Just now", "size": 9.5, "font": FONT_MONO, "color": MUTED_LIGHT}]}])

    s18.add_textbox(
        ax + 20,
        ay + 58,
        aw - 40,
        54,
        [
            {
                "spc_after": 4,
                "runs": [
                    {"text": "To          ", "size": 11.5, "font": FONT_SANS, "color": MUTED_LIGHT},
                    {"text": "alex.rivera@example.com", "size": 11.5, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                ],
            },
            {
                "runs": [
                    {"text": "Subject  ", "size": 11.5, "font": FONT_SANS, "color": MUTED_LIGHT},
                    {"text": "Tomorrow’s 10 AM meeting", "size": 11.5, "font": FONT_SANS, "color": INK_LIGHT, "bold": True},
                ],
            },
        ],
    )
    s18.add_rect(ax + 20, ay + 116, aw - 40, 1, fill=BORDER_LIGHT)
    s18.add_rect(ax + 20, ay + 128, aw - 40, 128, fill="F6F4EF", radius=8500)
    s18.add_textbox(
        ax + 36,
        ay + 142,
        aw - 72,
        104,
        [
            {
                "line_spc": 140,
                "runs": [
                    {
                        "text": "Hi Alex — thanks for the quick heads-up! No problem at all moving tomorrow’s 10 AM session. Thursday at 2:00 PM works great on my end. Let me know if that suits you.",
                        "size": 11.8,
                        "font": FONT_SANS,
                        "color": "2A2D32",
                    }
                ],
            }
        ],
    )

    by = ay + 276
    s18.add_rect(ax + 20, by, 210, 44, fill=EMERALD_LIGHT, radius=16000)
    s18.add_textbox(ax + 20, by + 11, 210, 24, [{"align": "ctr", "runs": [{"text": "✓  Send Now", "size": 11.5, "font": FONT_SANS, "color": WHITE, "bold": True}]}])
    s18.add_rect(ax + 242, by, 180, 44, fill=WHITE, line="C8C4BC", line_pt=1.0, radius=16000)
    s18.add_textbox(ax + 242, by + 11, 180, 24, [{"align": "ctr", "runs": [{"text": "Save as Draft", "size": 11.5, "font": FONT_SANS, "color": INK_LIGHT, "bold": True}]}])
    s18.add_rect(ax + 434, by, 115, 44, fill="F1EFEA", radius=16000)
    s18.add_textbox(ax + 434, by + 11, 115, 24, [{"align": "ctr", "runs": [{"text": "Cancel", "size": 11.5, "font": FONT_SANS, "color": MUTED_LIGHT, "bold": True}]}])
    s18.add_footer()
    slides.append(s18)

    # ------------------------------------------------------------------
    # SLIDE 19: CHAPTER 05 (hero-ch3-whatsapp.jpg)
    # ------------------------------------------------------------------
    add_chapter_slide(
        slides,
        slide_num=19,
        total=total,
        media_name="image6.jpg",
        chapter_num="05",
        eyebrow="Chapter 05 · 15:05 – 15:35",
        title_runs=[
            {"text": "AI beyond the ", "color": INK_DARK},
            {"text": "chat window", "color": EMERALD_DARK, "italic": True},
        ],
        subtitle="Catching up on busy WhatsApp threads — and connecting Gmail straight to WhatsApp in one sentence.",
        footer_section="05 · WhatsApp & Integrations",
        title_size=50,
        title_h=164,
    )

    # ------------------------------------------------------------------
    # SLIDE 20: LIVE WHATSAPP & CROSS-APP MAGIC + /browser SKILLS NOTE
    # ------------------------------------------------------------------
    s20 = SlideBuilder(BG_DARK, True, 20, total, "05 · Cross-App Magic")
    s20.add_eyebrow(72, 46, "15:05 – 15:35 · Live WhatsApp & Cross-App Magic", 760)
    s20.add_textbox(
        72,
        78,
        1120,
        64,
        [
            {
                "runs": [
                    {"text": "Tame WhatsApp. Let Gmail ", "size": 40, "font": FONT_SERIF, "color": INK_DARK},
                    {"text": "talk", "size": 40, "font": FONT_SERIF, "color": EMERALD_DARK, "italic": True},
                    {"text": " to it.", "size": 40, "font": FONT_SERIF, "color": INK_DARK},
                ]
            }
        ],
    )

    # Top 2 Prompt Cards
    s20.add_rect(72, 158, 558, 252, fill=CARD_LIGHT, radius=7500)
    s20.add_textbox(100, 180, 502, 22, [{"runs": [{"text": "01 · UNREAD WHATSAPP TRIAGE", "size": 9.8, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 110}]}])
    s20.add_textbox(100, 210, 502, 146, [{"line_spc": 118, "runs": [{"text": "“Check my unread WhatsApp chats, tell me who’s waiting on a reply, and summarize my team group.”", "size": 22, "font": FONT_SERIF, "color": INK_LIGHT}]}])
    s20.add_textbox(100, 366, 502, 28, [{"runs": [{"text": "Skip endless scrolling — get clear owners, open questions, and deadlines.", "size": 11.8, "font": FONT_SANS, "color": MUTED_LIGHT}]}])

    s20.add_rect(650, 158, 558, 252, fill=CARD_LIGHT, radius=7500)
    s20.add_rect(650, 158, 7, 252, fill=EMERALD_DARK)
    s20.add_textbox(680, 180, 502, 22, [{"runs": [{"text": "02 · CROSS-APP FLOW · GMAIL → WHATSAPP", "size": 9.8, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 110}]}])
    s20.add_textbox(680, 210, 502, 146, [{"line_spc": 118, "runs": [{"text": "“Check my Gmail for any cancelled meetings today, then draft a short WhatsApp update to my team.”", "size": 22, "font": FONT_SERIF, "color": INK_LIGHT}]}])
    s20.add_textbox(680, 366, 502, 28, [{"runs": [{"text": "One plain-English prompt bridges two everyday apps seamlessly.", "size": 11.8, "font": FONT_SANS, "color": MUTED_LIGHT}]}])

    # Middle 3-step visual flow
    flow_steps = [
        ("STEP 01 · GMAIL", "Reads cancellation", "Finds the cancelled meeting, time, and organizer automatically.", False),
        ("STEP 02 · WHATSAPP", "Opens team chat", "Locates your team thread and prepares a crisp, helpful update.", False),
        ("STEP 03 · YOUR CALL", "Holds at Send Now", "Waits on your Chrome approval card before anyone sees it.", True),
    ]
    for i, (kicker, title, desc, final) in enumerate(flow_steps):
        fx = 72 + i * (354 + 37)
        s20.add_rect(fx, 428, 354, 128, fill=TERRACOTTA_DARK_BG if final else CARD_DARK, line=TERRACOTTA if final else BORDER_DARK, line_pt=1.4 if final else 1.0, radius=9000)
        s20.add_textbox(
            fx + 20,
            442,
            314,
            102,
            [
                {"spc_after": 4, "runs": [{"text": kicker, "size": 9.2, "font": FONT_MONO, "color": TERRACOTTA_LIGHT if final else EMERALD_DARK, "bold": True, "track": 100}]},
                {"spc_after": 4, "runs": [{"text": title, "size": 14, "font": FONT_SANS, "color": INK_DARK, "bold": True}]},
                {"line_spc": 130, "runs": [{"text": desc, "size": 11.2, "font": FONT_SANS, "color": MUTED_DARK}]},
            ],
        )
        if i < 2:
            s20.add_textbox(fx + 356, 476, 33, 30, [{"align": "ctr", "runs": [{"text": "→", "size": 20, "font": FONT_SANS, "color": EMERALD_DARK, "bold": True}]}])

    # Bottom /browser Skills Note
    s20.add_rect(72, 574, 1136, 56, fill=EMERALD_TINT_DARK, line=EMERALD_DARK, line_pt=1.0, radius=12000)
    s20.add_textbox(
        94,
        591,
        920,
        26,
        [
            {
                "runs": [
                    {"text": "Reusable /browser Skills ", "size": 12.2, "font": FONT_MONO, "color": EMERALD_TEXT_DARK, "bold": True},
                    {"text": "extend this pattern to LinkedIn, Sheets, Notion & any site you use.", "size": 12.5, "font": FONT_SANS, "color": "EAF7F1"},
                ]
            }
        ],
    )
    s20.add_textbox(1030, 592, 156, 22, [{"align": "r", "runs": [{"text": "EXTENDABLE PATTERN", "size": 9, "font": FONT_MONO, "color": EMERALD_TEXT_DARK, "bold": True, "track": 80}]}])
    s20.add_footer()
    slides.append(s20)

    # ------------------------------------------------------------------
    # SLIDE 21: CHAPTER 06 (hero-ch4-safety.jpg)
    # ------------------------------------------------------------------
    add_chapter_slide(
        slides,
        slide_num=21,
        total=total,
        media_name="image7.jpg",
        chapter_num="06",
        eyebrow="Chapter 06 · 15:35 – 16:15",
        title_runs=[
            {"text": "The computer is ", "color": INK_DARK},
            {"text": "yours.", "color": EMERALD_DARK, "italic": True},
            {"text": " AI agents in action.", "color": INK_DARK},
        ],
        subtitle="Anything you repeat on your computer — clicks, forms, files, emails, messages — can be automated through AI, with you in control.",
        footer_section="06 · AI Agents in Action",
        title_size=46,
        title_h=176,
    )

    # ------------------------------------------------------------------
    # SLIDE 22: KEYBOARD & MOUSE AGENTS + 4 SAFETY RULES
    # ------------------------------------------------------------------
    s22 = SlideBuilder(BG_LIGHT, False, 22, total, "06 · Agents & 4 Rules")
    s22.add_eyebrow(72, 46, "15:35 – 16:15 · Keyboard & Mouse Agents + Safety", 780)
    s22.add_textbox(
        72,
        78,
        1120,
        62,
        [
            {
                "runs": [
                    {"text": "What agents can do — and ", "size": 38, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "four rules", "size": 38, "font": FONT_SERIF, "color": EMERALD_LIGHT, "italic": True},
                    {"text": " to stay safe", "size": 38, "font": FONT_SERIF, "color": INK_LIGHT},
                ]
            }
        ],
    )

    # Top 3 Capability Pills
    caps = [
        ("01", "Navigate tabs & fill repetitive web forms"),
        ("02", "Organize files, sheets & slide decks"),
        ("03", "Draft across Gmail, WhatsApp & daily apps"),
    ]
    for i, (num, text) in enumerate(caps):
        px_c = 72 + i * (369 + 14)
        s22.add_rect(px_c, 154, 369, 52, fill=BG_STONE, line=BORDER_LIGHT, radius=14000)
        s22.add_rect(px_c + 14, 168, 24, 24, fill=EMERALD_LIGHT, radius=22000)
        s22.add_textbox(px_c + 14, 172, 24, 18, [{"align": "ctr", "runs": [{"text": num, "size": 9, "font": FONT_MONO, "color": WHITE, "bold": True}]}])
        s22.add_textbox(px_c + 48, 170, 310, 24, [{"runs": [{"text": text, "size": 11.8, "font": FONT_SANS, "color": INK_LIGHT, "bold": True}]}])

    # 2x2 Alternating Safety Rules
    rules = [
        ("RULE 01", "Keep “Ask before sending” on",
         "Always keep human approval turned on for work, finance, HR, and client threads where tone and accuracy matter.", False),
        ("RULE 02", "Never share passwords or OTPs",
         "Local connectors reuse your existing browser login — never paste passwords, PINs, or one-time codes into prompts.", True),
        ("RULE 03", "Start with Read & Summarize",
         "Build comfort on low-risk triage first before letting any AI agent draft, click, or submit forms on your behalf.", True),
        ("RULE 04", "Hit Pause anytime",
         "One click on Pause AI disconnects your assistant instantly — you stay the pilot at every step.", False),
    ]
    for idx, (num, title, desc, dark_card) in enumerate(rules):
        col = idx % 2
        row = idx // 2
        rx = 72 + col * (560 + 16)
        ry = 224 + row * (196 + 16)
        s22.add_rect(rx, ry, 560, 196, fill=INK_LIGHT if dark_card else CARD_LIGHT, line=None if dark_card else BORDER_LIGHT, radius=8500)
        s22.add_textbox(
            rx + 26,
            ry + 22,
            508,
            152,
            [
                {"spc_after": 5, "runs": [{"text": num, "size": 9.5, "font": FONT_MONO, "color": EMERALD_DARK if dark_card else EMERALD_LIGHT, "bold": True, "track": 120}]},
                {"spc_after": 8, "runs": [{"text": title, "size": 22, "font": FONT_SERIF, "color": INK_DARK if dark_card else INK_LIGHT}]},
                {"line_spc": 138, "runs": [{"text": desc, "size": 12.2, "font": FONT_SANS, "color": MUTED_DARK if dark_card else MUTED_LIGHT}]},
            ],
        )
    s22.add_footer()
    slides.append(s22)

    # ------------------------------------------------------------------
    # SLIDE 23: CLOSING & AFTERNOON SNACKS
    # ------------------------------------------------------------------
    s23 = SlideBuilder(BG_DARK, True, 23, total, "Closing & Snacks")
    s23.add_rect(970, -70, 380, 380, fill=EMERALD_DARK, alpha=16000, geom="ellipse")
    s23.add_rect(1042, 58, 168, 168, fill=EMERALD_LIGHT, alpha=90000, geom="ellipse")

    s23.add_eyebrow(72, 108, "16:15 – 16:30 · The Takeaway & Afternoon Snacks", 680)
    s23.add_textbox(
        72,
        142,
        1020,
        118,
        [
            {
                "line_spc": 106,
                "runs": [
                    {"text": "If you do it on a screen, ", "size": 48, "font": FONT_SERIF, "color": INK_DARK},
                    {"text": "AI can automate it.", "size": 48, "font": FONT_SERIF, "color": EMERALD_DARK, "italic": True},
                ]
            }
        ],
    )

    s23.add_rect(72, 286, 1020, 174, fill=CARD_LIGHT, radius=7500)
    s23.add_textbox(106, 312, 952, 24, [{"runs": [{"text": "THE CONFIDENCE YOU LEAVE WITH", "size": 10, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True, "track": 120}]}])
    s23.add_textbox(
        106,
        344,
        952,
        98,
        [
            {
                "line_spc": 135,
                "runs": [
                    {"text": "Next time I repeat a task on my computer, I will ask Antigravity to automate ", "size": 24, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "[ your task ]", "size": 19, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True},
                    {"text": ", and reclaim ", "size": 24, "font": FONT_SERIF, "color": INK_LIGHT},
                    {"text": "[ time saved ]", "size": 19, "font": FONT_MONO, "color": EMERALD_LIGHT, "bold": True},
                    {"text": ".", "size": 24, "font": FONT_SERIF, "color": INK_LIGHT},
                ],
            }
        ],
    )

    s23.add_rect(72, 492, 68, 2.5, fill=EMERALD_DARK)
    s23.add_textbox(
        72,
        514,
        1080,
        66,
        [
            {
                "spc_after": 6,
                "runs": [{"text": "AI in Action: From Prompting to AI Agents · 26 August 2026", "size": 14.5, "font": FONT_SANS, "color": INK_DARK, "bold": True}],
            },
            {
                "runs": [
                    {
                        "text": "ISHMUM JAWAD KHAN  ·  ALAMIN MAHMUD  ·  09:00 – 16:30",
                        "size": 10.5,
                        "font": FONT_MONO,
                        "color": MUTED_DARK,
                        "track": 90,
                    }
                ]
            },
        ],
    )
    s23.add_footer()
    slides.append(s23)

    return slides


def build_pptx(output_path: Path) -> None:
    slides = build_slides()
    n = len(slides)

    content_types_slides = "".join(
        f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
        for i in range(1, n + 1)
    )
    content_types = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
  {content_types_slides}
</Types>
"""

    root_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>
"""

    sld_id_lst = "".join(f'<p:sldId id="{256 + i}" r:id="rId{i + 1}"/>' for i in range(1, n + 1))
    presentation_xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
                saveSubsetFonts="1">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>{sld_id_lst}</p:sldIdLst>
  <p:sldSz cx="{SLIDE_W}" cy="{SLIDE_H}" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>
"""

    pres_rels_slides = "".join(
        f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i}.xml"/>'
        for i in range(1, n + 1)
    )
    presentation_rels = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  {pres_rels_slides}
</Relationships>
"""

    slide_master_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
             xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>
"""

    slide_master_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>
"""

    slide_layout_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
             xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
             type="blank" preserve="1">
  <p:cSld name="Blank">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>
"""

    slide_layout_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>
"""

    theme_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="AI in Action Editorial">
  <a:themeElements>
    <a:clrScheme name="Editorial">
      <a:dk1><a:srgbClr val="141517"/></a:dk1>
      <a:lt1><a:srgbClr val="F3EFE7"/></a:lt1>
      <a:dk2><a:srgbClr val="0E1011"/></a:dk2>
      <a:lt2><a:srgbClr val="FAF8F4"/></a:lt2>
      <a:accent1><a:srgbClr val="0F8B6D"/></a:accent1>
      <a:accent2><a:srgbClr val="D96B27"/></a:accent2>
      <a:accent3><a:srgbClr val="22C58B"/></a:accent3>
      <a:accent4><a:srgbClr val="52565E"/></a:accent4>
      <a:accent5><a:srgbClr val="E9E2D6"/></a:accent5>
      <a:accent6><a:srgbClr val="16191B"/></a:accent6>
      <a:hlink><a:srgbClr val="0F8B6D"/></a:hlink>
      <a:folHlink><a:srgbClr val="52565E"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Editorial">
      <a:majorFont><a:latin typeface="Georgia"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Helvetica Neue"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Editorial">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>
"""

    core_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
                   xmlns:dc="http://purl.org/dc/elements/1.1/"
                   xmlns:dcterms="http://purl.org/dc/terms/"
                   xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>AI in Action: From Prompting to AI Agents</dc:title>
  <dc:creator>Ishmum Jawad Khan &amp; Alamin Mahmud</dc:creator>
  <dc:subject>26 August 2026 Full-Day Workshop (09:00 - 16:30)</dc:subject>
</cp:coreProperties>
"""

    app_xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>AI in Action OOXML Builder</Application>
  <Slides>{n}</Slides>
  <PresentationFormat>Widescreen</PresentationFormat>
</Properties>
"""

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("docProps/core.xml", core_xml)
        zf.writestr("docProps/app.xml", app_xml)
        zf.writestr("ppt/presentation.xml", presentation_xml)
        zf.writestr("ppt/_rels/presentation.xml.rels", presentation_rels)
        zf.writestr("ppt/slideMasters/slideMaster1.xml", slide_master_xml)
        zf.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", slide_master_rels)
        zf.writestr("ppt/slideLayouts/slideLayout1.xml", slide_layout_xml)
        zf.writestr("ppt/slideLayouts/_rels/slideLayout1.xml.rels", slide_layout_rels)
        zf.writestr("ppt/theme/theme1.xml", theme_xml)

        for media_name, asset_path in HERO_IMAGES:
            if not asset_path.exists():
                raise FileNotFoundError(f"Missing hero image: {asset_path}")
            zf.writestr(f"ppt/media/{media_name}", asset_path.read_bytes())

        for idx, slide in enumerate(slides, start=1):
            zf.writestr(f"ppt/slides/slide{idx}.xml", slide.to_xml())
            zf.writestr(f"ppt/slides/_rels/slide{idx}.xml.rels", slide.rels_xml())

    xml_count = 0
    slide_count = 0
    media_count = 0
    with zipfile.ZipFile(output_path, "r") as zf:
        for name in zf.namelist():
            if name.endswith(".xml") or name.endswith(".rels"):
                ET.fromstring(zf.read(name))
                xml_count += 1
            if name.startswith("ppt/slides/slide") and name.endswith(".xml"):
                slide_count += 1
            if name.startswith("ppt/media/"):
                media_count += 1

    size_kb = output_path.stat().st_size / 1024
    print(f"Built {output_path} ({size_kb:.1f} KB)")
    print(f"Validated {xml_count} XML/RELS entries (0 errors), {slide_count} slides, {media_count} embedded hero images.")


if __name__ == "__main__":
    build_pptx(OUTPUT_PPTX)
