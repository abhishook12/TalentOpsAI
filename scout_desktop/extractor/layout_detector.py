"""
extractor/layout_detector.py — Spatial & Semantic Layout Detector for Candidate Profiles

Decomposes structured OCR lines and spatial coordinates into semantic profile regions:
- PROFILE_HEADER: Primary card containing candidate photo, name, headline, location, company
- ABOUT_REGION: Narrative summary
- EXPERIENCE_REGION: Career timeline and role history
- EDUCATION_REGION: Degrees and institutions
- SKILLS_REGION: Verified skills list
- UI_ACTION_REGION: Buttons (Connect, Message, Follow, More, Save) and navigation tabs

Enforces strict zoning:
Candidate NAME must originate strictly from PROFILE_HEADER.
Candidate CURRENT_TITLE originates from HEADLINE or primary role in PROFILE_HEADER.
Candidate LOCATION originates from location metadata within PROFILE_HEADER.
"""

from __future__ import annotations
import re
from typing import List, Dict, Any, Optional
from dataclasses import dataclass, field

from .patterns import (
    BROWSER_CHROME_NOISE,
    QUALIFICATION_AND_REQUIREMENT_WORDS,
    CHECKMARK_AND_STATUS_SYMBOLS,
)
from .location_resolver import LocationResolver


REGION_PROFILE_HEADER = "PROFILE_HEADER"
REGION_ABOUT = "ABOUT_REGION"
REGION_EXPERIENCE = "EXPERIENCE_REGION"
REGION_EDUCATION = "EDUCATION_REGION"
REGION_SKILLS = "SKILLS_REGION"
REGION_UI_ACTIONS = "UI_ACTION_REGION"
REGION_OTHER = "OTHER_REGION"


@dataclass
class ProfileLayout:
    """Represents the decomposed semantic regions of a professional profile page."""
    header_lines: List[str] = field(default_factory=list)
    headline_candidates: List[str] = field(default_factory=list)
    location_candidates: List[str] = field(default_factory=list)
    company_candidates: List[str] = field(default_factory=list)
    about_lines: List[str] = field(default_factory=list)
    experience_lines: List[str] = field(default_factory=list)
    education_lines: List[str] = field(default_factory=list)
    skills_lines: List[str] = field(default_factory=list)
    ui_noise_lines: List[str] = field(default_factory=list)
    raw_zones: Dict[str, List[str]] = field(default_factory=dict)


class LayoutDetector:
    """
    Analyzes ordered text lines from an active profile view and partitions them into
    authoritative semantic regions.
    """

    SECTION_HEADERS = [
        (REGION_ABOUT, re.compile(r"^(?:About|Summary|Overview)\b", re.IGNORECASE)),
        (REGION_EXPERIENCE, re.compile(r"^(?:Experience|Work\s*experience|Career\s*history)\b", re.IGNORECASE)),
        (REGION_EDUCATION, re.compile(r"^(?:Education|Academic\s*background)\b", re.IGNORECASE)),
        (REGION_SKILLS, re.compile(r"^(?:Skills|Top\s*skills|Core\s*competencies)\b", re.IGNORECASE)),
        (REGION_UI_ACTIONS, re.compile(r"^(?:Activity|Featured|Licenses|Recommendations|Interests|Languages|Volunteer|Publications|Honors|Courses)\b", re.IGNORECASE)),
    ]

    UI_ACTION_WORDS = {
        "connect", "message", "follow", "more", "save", "share", "pending", "open to",
        "send message", "endorse", "view profile", "contact info", "see all", "show more"
    }

    @classmethod
    def detect_layout(cls, lines: List[str]) -> ProfileLayout:
        """Segments raw line list into structured ProfileLayout."""
        clean_lines = [l.strip() for l in lines if l and l.strip()]
        layout = ProfileLayout()

        current_region = REGION_PROFILE_HEADER
        zones: Dict[str, List[str]] = {
            REGION_PROFILE_HEADER: [],
            REGION_ABOUT: [],
            REGION_EXPERIENCE: [],
            REGION_EDUCATION: [],
            REGION_SKILLS: [],
            REGION_UI_ACTIONS: [],
            REGION_OTHER: [],
        }

        for line in clean_lines:
            matched_region = None
            for region_name, pat in cls.SECTION_HEADERS:
                if pat.match(line):
                    matched_region = region_name
                    break

            if matched_region:
                current_region = matched_region
                # Record the section header itself as UI/section noise
                zones[REGION_UI_ACTIONS].append(line)
                continue

            # Check for inline UI action buttons, browser chrome, bookmarks, and qualification items
            line_low = line.lower()

            # Reject social-proof and connection count lines from profile header
            if (
                re.search(r"\b(?:followed\s+by|mutual\s+connections?|\d+\s*connections?|connections?\s+in\s+common|people\s+you\s+may)\b", line_low)
                or re.match(r"^\d+\+?\s*(?:connections?|followers?)$", line_low)
            ):
                zones[REGION_UI_ACTIONS].append(line)
                continue

            # Pre-clean: Strip trailing "· Contact info" / bullet separators from lines before
            # checking for CHECKMARK_AND_STATUS_SYMBOLS, so location lines like
            # "New York, United States · Contact info" aren't killed by the middle dot.
            line_for_check = re.sub(r"\s*[-–—·•\u00B7\u2022\u2219\u25E6|,.:/\\]+\s*[Cc]ontact\s*[Ii]nfo.*$", "", line).strip()
            line_for_check = re.sub(r"\s*Contact\s*info.*$", "", line_for_check, flags=re.IGNORECASE).strip()
            line_for_check = re.sub(r"[\s\-_–—·•|:;.,]+$", "", line_for_check).strip()
            # Strip trailing degree badges (· 2nd, • 1st, · 3rd+) which also contain middle dots
            line_for_check = re.sub(r"\s*[·•\u00B7\u2022\u2219\u25E6\u2013\u2014|]+\s*(?:1st|2nd|3rd\+?).*$", "", line_for_check, flags=re.IGNORECASE).strip()

            if (
                line_low in cls.UI_ACTION_WORDS
                or line_low in BROWSER_CHROME_NOISE
                or line_low in QUALIFICATION_AND_REQUIREMENT_WORDS
                or any(c in CHECKMARK_AND_STATUS_SYMBOLS for c in line_for_check)
                or re.match(r"^(?:all|every|other|another|any)\s+(?:bookmarks?|tabs?|windows?|files?|profiles?|candidates?|pages?|apps?|tools?|items?|results?|shortcuts?|folders?)$", line_low)
            ):
                zones[REGION_UI_ACTIONS].append(line)
                continue

            # If the line was cleaned (Contact info / degree badge stripped), use the cleaned version
            if line_for_check and line_for_check != line:
                line = line_for_check

            zones[current_region].append(line)

        layout.header_lines = zones[REGION_PROFILE_HEADER]
        layout.about_lines = zones[REGION_ABOUT]
        layout.experience_lines = zones[REGION_EXPERIENCE]
        layout.education_lines = zones[REGION_EDUCATION]
        layout.skills_lines = zones[REGION_SKILLS]
        layout.ui_noise_lines = zones[REGION_UI_ACTIONS]
        layout.raw_zones = zones

        # Sub-segment header lines into Headline, Location, Company
        cls._subsegment_header(layout)

        return layout

    @classmethod
    def _subsegment_header(cls, layout: ProfileLayout):
        """
        Parses the PROFILE_HEADER lines into:
        - Name candidates (top prominent text)
        - Headline candidates (lines below name)
        - Location candidates (geographic patterns)
        - Current company candidates (company patterns)
        """
        header = layout.header_lines
        if not header:
            return

        for idx, line in enumerate(header):
            t_low = line.lower()

            # Skip UI actions and notifications — but NOT "contact info" since it appears
            # as a suffix on LinkedIn location lines (e.g. "New York, United States · Contact info").
            # Instead, strip "Contact info" and bullet separators from the line and continue processing.
            if any(btn in t_low for btn in ["connect", "message", "follow", "share", "more", "save"]):
                continue

            # Strip trailing "· Contact info" / "Contact info" and trailing punctuation from the line so the location part is preserved
            import re as _re
            line = _re.sub(r"\s*[-–—·•\u00B7\u2022\u2219\u25E6|,.:/\\]+\s*[Cc]ontact\s*[Ii]nfo.*$", "", line).strip()
            line = _re.sub(r"\s*Contact\s*info.*$", "", line, flags=_re.IGNORECASE).strip()
            line = _re.sub(r"[\s\-_–—·•|:;.,]+$", "", line).strip()
            t_low = line.lower()
            if not line:
                continue

            # Skip social-proof noise lines that might remain in header
            if re.search(r"\b(?:followed\s+by|mutual\s+connections?|\d+\s*connections?|connections?\s+in\s+common|people\s+you\s+may)\b", t_low):
                continue

            # Skip educational institutions and school lines (even if they contain a state name like "University of California")
            if re.search(r"\b(?:university|college|school|institute|academy|polytechnic)\b", line, re.IGNORECASE):
                continue

            # Skip lines with person certification suffixes (e.g. "Emily Watson, SHRM-CP", "John Doe, PMP")
            if re.search(r"\b(?:shrm(?:-cp|-scp)?|pmp|cpa|mba|phd|md|jd|sphr|phr|cipd|gphr)\b", line, re.IGNORECASE):
                continue

            # Location indicators: city, state, country, 'greater ... area'
            loc_res = LocationResolver.resolve(line)
            is_loc = bool(loc_res.display_name and not loc_res.is_corrupted and loc_res.confidence >= 0.70)
            if not is_loc:
                is_loc = bool(re.search(
                    r"\b(?:area|greater|united\s+states|india|canada|united\s+kingdom|germany|france|australia|"
                    r"south\s+africa|ireland|netherlands|switzerland|spain|italy|brazil|mexico|japan|poland|"
                    r"sweden|uae|dubai|nigeria|kenya|new\s+zealand|singapore|israel|philippines|"
                    r"california|texas|new\s+york|florida|washington|ohio|illinois|georgia|north\s+carolina|"
                    r"massachusetts|pennsylvania|colorado|virginia|michigan|arizona|new\s+jersey|eastern\s+cape|western\s+cape|"
                    r"london|berlin|paris|sydney|singapore|bangalore|delhi|mumbai|hyderabad|pune|"
                    r"san\s+francisco|seattle|austin|chicago|boston|new\s+york\s+city|port\s+elizabeth|cape\s+town|johannesburg|cork)\b|"
                    r"[A-Za-z\s]+,\s*[A-Z]{2}\b|[A-Za-z\s]+(?:,\s*[A-Za-z\s]+)+$",
                    line,
                    re.IGNORECASE,
                ))
            if is_loc and len(line) < 100:
                layout.location_candidates.append(line)
                continue

            # Company indicators: "at ...", "@ ...", or corporate keywords
            m_comp = re.search(r"\b(?:at|@)\s+([A-Za-z0-9\s\.\-&]+)", line, re.IGNORECASE)
            if m_comp:
                layout.company_candidates.append(m_comp.group(1).strip())

            # Headline candidates: usually 2nd or 3rd line in header
            if idx > 0 and len(line) > 10 and not is_loc:
                layout.headline_candidates.append(line)
