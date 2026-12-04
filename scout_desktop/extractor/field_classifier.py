"""
extractor/field_classifier.py — Field-Specific Semantic Extraction & Validation Engine

Enforces strict boundaries on every candidate field:
1. Name: Must possess human name characteristics, occur strictly in PROFILE_HEADER,
   and reject UI actions, navigation items, and window notification prefixes ("54 | ").
2. Title: Job headline recognition; rejects section headings ("Experience", "Overview").
3. Company: Resolves employer entities and strips noise.
4. Profile URL: First-class identity key extracted from browser context.
"""

from __future__ import annotations
import re
import urllib.parse
from typing import Optional, Dict, Any, List, Tuple
from dataclasses import dataclass

from scout_desktop.extractor.patterns import (
    is_valid_person_name,
    clean_person_name,
    is_plausible_title,
    is_valid_company_name,
    clean_company_name,
    clean_title_and_company,
    clean_job_title,
    classify_semantic_entity,
    is_valid_location,
    SECTION_HEADERS,
    WORKPLACE_TYPES_SET,
    BROWSER_CHROME_NOISE,
    QUALIFICATION_AND_REQUIREMENT_WORDS,
    CHECKMARK_AND_STATUS_SYMBOLS,
    is_valid_location,
    is_plausible_school,
    register_learned_entity,
)


@dataclass
class ExtractedFields:
    canonical_name: Optional[str] = None
    name_confidence: float = 0.0
    current_title: Optional[str] = None
    title_confidence: float = 0.0
    current_company: Optional[str] = None
    company_confidence: float = 0.0
    canonical_profile_url: Optional[str] = None
    url_confidence: float = 0.0
    field_evidence: Dict[str, str] = None


class FieldClassifier:
    """
    Dedicated classifier extracting and corroborating individual fields.
    """

    UI_ACTION_WORDS = {
        "overview", "about", "people", "experience", "education", "skills",
        "activity", "connect", "message", "follow", "home", "search",
        "notifications", "settings", "jobs", "more", "save", "share",
        "active window", "skip to", "view profile", "send message"
    }

    @classmethod
    def sanitize_window_title_name(cls, raw_title: str) -> Optional[str]:
        """
        Cleans notification badges and browser suffixes from window title.
        Example: '(54) Ritik Sharma | LinkedIn - Google Chrome' -> 'Ritik Sharma'
        Example: '54 | Ritik Sharma | LinkedIn' -> 'Ritik Sharma'
        """
        if not raw_title:
            return None

        # 1. Strip browser suffix
        t = re.sub(
            r"\s*[-—|]\s*(?:Google Chrome|Microsoft Edge|Mozilla Firefox|Brave|Opera)\s*$",
            "",
            raw_title.strip(),
            flags=re.IGNORECASE,
        )

        # 2. Match LinkedIn pattern
        # Handles (54), [54], 54 |, or other notification prefixes
        m = re.match(r"^(?:[\(\[]?\d+\+?[\)\]]?\s*[|•·–—\-]?\s*)?(.*?)\s*[|•·–—\-]\s*LinkedIn", t, flags=re.IGNORECASE)
        if m:
            cand = m.group(1).strip()
            # Double check for leftover leading digit fragments like "54 | Ritik"
            cand = re.sub(r"^\d+\s*[|•·–—\-]\s*", "", cand).strip()
            cand_clean = clean_person_name(cand)
            if cand_clean and not cls.is_ui_noise(cand_clean):
                return cand_clean

        # 3. Match ZoomInfo or Apollo pattern
        m_zi = re.match(r"^(?:ZoomInfo\s*(?:Lite)?\s*[-–|]\s*)?([^|•·–\n]+?)(?:\s*[|•·–]\s*ZoomInfo.*)?$", t, flags=re.IGNORECASE)
        if m_zi:
            cand = m_zi.group(1).strip()
            cand = re.sub(r"^\d+\s*[|•·–—\-]\s*", "", cand).strip()
            cand_clean = clean_person_name(cand)
            if cand_clean and not cls.is_ui_noise(cand_clean):
                return cand_clean

        return None

    @classmethod
    def is_ui_noise(cls, text: Optional[str]) -> bool:
        """Determines if a string is a known UI button, navigation word, section heading, or action."""
        if not text:
            return True
        t_low = text.strip().lower()
        if (
            t_low in cls.UI_ACTION_WORDS
            or t_low in SECTION_HEADERS
            or t_low in WORKPLACE_TYPES_SET
            or t_low in BROWSER_CHROME_NOISE
            or t_low in QUALIFICATION_AND_REQUIREMENT_WORDS
            or any(c in CHECKMARK_AND_STATUS_SYMBOLS for c in text)
            or re.search(r"\b(?:followed\s+by|mutual\s+connections?|\d+\+?\s*connections?|connections?\s+in\s+common|people\s+you\s+may)\b", t_low)
            or re.match(r"^\d+\+?\s*(?:connections?|followers?)$", t_low)
            or re.match(r"^(?:all|every|other|another|any)\s+(?:bookmarks?|tabs?|windows?|files?|profiles?|candidates?|pages?|apps?|tools?|items?|results?|shortcuts?|folders?)$", t_low)
        ):
            return True
        if any(w == t_low for w in ["overview", "connect", "message", "more", "save", "active window"]):
            return True
        # Check if contains phrases like "REASON: Overview"
        if "reason:" in t_low or ("overview" in t_low and len(t_low) < 15):
            return True
        return False

    @classmethod
    def extract_name_from_header(cls, header_lines: List[str], window_title: str = "") -> Tuple[Optional[str], float, str]:
        """
        Extracts candidate name strictly from PROFILE_HEADER lines.
        Returns: (canonical_name, confidence, evidence)
        """
        # First priority: Title-corroborated name if window title has high confidence
        title_name = cls.sanitize_window_title_name(window_title)

        if header_lines:
            for idx, line in enumerate(header_lines[:6]):
                if cls.is_ui_noise(line):
                    continue

                cleaned = clean_person_name(line)
                if cleaned and is_valid_person_name(cleaned):
                    # Check if matches window title
                    if title_name and cleaned.lower() == title_name.lower():
                        return cleaned, 0.99, f"Profile header line #{idx+1} corroborated by window title"
                    # Even without title match, high confidence if in top 2 lines of header
                    conf = 0.94 if idx <= 1 else 0.85
                    return cleaned, conf, f"Profile header line #{idx+1}"

        if title_name and is_valid_person_name(title_name):
            return title_name, 0.90, "Window title pattern match"

        return None, 0.0, "No valid candidate name found in header"

    @classmethod
    def extract_title_and_company(
        cls,
        headline_lines: List[str],
        header_lines: List[str],
        experience_lines: List[str]
    ) -> Tuple[Optional[str], float, Optional[str], float]:
        """
        Extracts current job title and employer with confidence scores.
        """
        best_title = None
        title_conf = 0.0
        best_company = None
        comp_conf = 0.0

        # Pass 1: Parse headline lines (e.g. "Senior Technical Recruiter at Amazon")
        search_lines = headline_lines if headline_lines else header_lines[1:5]
        for line in search_lines:
            if cls.is_ui_noise(line):
                continue

            t, c = clean_title_and_company(line)
            if t:
                if not is_plausible_title(t):
                    from .neural_lexicon_repair import lexicon_repair
                    rep_t, rep_score = lexicon_repair.repair_title(t)
                    if rep_score >= 0.78 and is_plausible_title(rep_t):
                        t = rep_t
                if is_plausible_title(t):
                    best_title = t
                    title_conf = 0.95
            if c:
                from .neural_lexicon_repair import lexicon_repair
                c, _ = lexicon_repair.repair_company_name(c)
                if is_valid_company_name(c) and not cls.is_ui_noise(c):
                    se = classify_semantic_entity(c)
                    if se.get("entity_type") == "COMPANY":
                        best_company = c
                        comp_conf = 0.90
            if best_title and best_company:
                return best_title, title_conf, best_company, comp_conf

        # Pass 2: Inspect Experience section for current position
        if experience_lines and (not best_title or not best_company):
            for i, line in enumerate(experience_lines[:12]):
                if cls.is_ui_noise(line):
                    continue

                # Check inline Title at Company
                if not best_title or not best_company:
                    t_inline, c_inline = clean_title_and_company(line)
                    if t_inline and not is_plausible_title(t_inline):
                        from .neural_lexicon_repair import lexicon_repair
                        rep_ti, rep_si = lexicon_repair.repair_title(t_inline)
                        if rep_si >= 0.78 and is_plausible_title(rep_ti):
                            t_inline = rep_ti
                    if not best_title and t_inline and is_plausible_title(t_inline):
                        best_title = t_inline
                        title_conf = 0.90
                    if c_inline:
                        from .neural_lexicon_repair import lexicon_repair
                        c_inline, _ = lexicon_repair.repair_company_name(c_inline)
                        if not best_company and is_valid_company_name(c_inline) and not cls.is_ui_noise(c_inline):
                            if classify_semantic_entity(c_inline).get("entity_type") == "COMPANY":
                                best_company = c_inline
                                comp_conf = 0.88
                    if best_title and best_company:
                        break

                # If line is a plausible title
                if not best_title and is_plausible_title(line):
                    cand_t = clean_job_title(line) or line.strip()
                    if is_plausible_title(cand_t):
                        best_title = cand_t
                        title_conf = 0.88
                        # Look ahead up to 3 lines for company (skipping dates, workplace types, noise)
                        if not best_company:
                            for j in range(i + 1, min(i + 4, len(experience_lines))):
                                nxt = experience_lines[j]
                                if cls.is_ui_noise(nxt):
                                    continue
                                cl_nxt = clean_company_name(nxt)
                                if cl_nxt and is_valid_company_name(cl_nxt) and not is_plausible_title(cl_nxt) and not cls.is_ui_noise(cl_nxt):
                                    if classify_semantic_entity(cl_nxt).get("entity_type") == "COMPANY":
                                        best_company = cl_nxt
                                        comp_conf = 0.85
                                        break
                    if best_title and best_company:
                        break

                # If line is a company name and we need company
                if not best_company:
                    cl_line = clean_company_name(line)
                    if cl_line and is_valid_company_name(cl_line) and not is_plausible_title(cl_line):
                        if classify_semantic_entity(cl_line).get("entity_type") == "COMPANY":
                            best_company = cl_line
                            comp_conf = 0.85
                            # Look ahead for title if still needed
                            if not best_title:
                                for j in range(i + 1, min(i + 4, len(experience_lines))):
                                    nxt = experience_lines[j]
                                    if cls.is_ui_noise(nxt):
                                        continue
                                    if is_plausible_title(nxt):
                                        cand_t = clean_job_title(nxt) or nxt.strip()
                                        if is_plausible_title(cand_t):
                                            best_title = cand_t
                                            title_conf = 0.88
                                            break
        # Pass 3: Inspect Header lines for company (e.g. right-side company card on LinkedIn header)
        # Handles cases where headline is title-only (e.g. "Staffing Advisor") and user has not scrolled to Experience yet
        rail_comp = cls.extract_linkedin_affiliation_company(header_lines)
        if rail_comp:
            has_explicit_at = any(re.search(r"\b(?:at|@)\b", l, re.IGNORECASE) for l in search_lines)
            if not best_company or not has_explicit_at:
                best_company = rail_comp
                comp_conf = 0.95

        if not best_company and header_lines:
            for line in header_lines:
                if cls.is_ui_noise(line):
                    continue
                cl_h = clean_company_name(line)
                if cl_h and is_valid_company_name(cl_h) and not is_plausible_title(cl_h) and not cls.is_ui_noise(cl_h):
                    se = classify_semantic_entity(cl_h)
                    if se.get("entity_type") == "COMPANY":
                        best_company = cl_h
                        comp_conf = 0.88
                        break

        # Pass 4: LinkedIn's compact affiliation rail can show an employer as a
        # bare proper name beside the profile, followed immediately by a school.
        # A bare employer such as "Morgan McKinley" deliberately fails the
        # generic company validator because it looks like a human name.  This
        # layout relationship is independent, visible evidence, so it is safe
        # to recognise it without weakening the global anti-noise rules.
        if not best_company and header_lines:
            best_company = cls.extract_linkedin_affiliation_company(header_lines)
            if best_company:
                comp_conf = 0.88

        return best_title, title_conf, best_company, comp_conf

    @classmethod
    def extract_linkedin_affiliation_company(cls, lines: List[str]) -> Optional[str]:
        """
        Extracts company name from compact LinkedIn affiliation rail lines.
        Prioritizes:
        1. Explicit '+ N more' LinkedIn affiliation pills (e.g. 'Temporary Staffing Professionals + 1 more')
        2. Verified corporate business entities (confidence >= 0.85)
        3. General valid non-title company names
        """
        # Pass 1: Prioritize explicit '+ N more' LinkedIn affiliation pills
        for line in lines:
            if not line or cls.is_ui_noise(line) or "|" in line:
                continue
            if re.search(r"\+\s*\d+\s+more\b", line, re.IGNORECASE):
                cl_raw = re.sub(r"\s*\+\s*\d+\s*(?:more)?\b.*$", "", line, flags=re.IGNORECASE).strip()
                cl_raw = re.sub(r"\s*[-–—·•|,.:/\\]+\s*[Cc]ontact\s*[Ii]nfo.*$", "", cl_raw).strip()
                cl_raw = re.sub(r"[\s\-_–—·•|:;.,]+$", "", cl_raw).strip()
                cand = clean_company_name(cl_raw)
                if cand and is_valid_company_name(cand) and not is_valid_location(cand):
                    return cand

        # Pass 2: Strong corporate entity markers (confidence >= 0.85)
        for line in lines:
            if not line or cls.is_ui_noise(line) or "|" in line:
                continue
            cl_raw = re.sub(r"\s*\+\s*\d+\s*(?:more)?\b.*$", "", line, flags=re.IGNORECASE).strip()
            cl_raw = re.sub(r"\s*[-–—·•|,.:/\\]+\s*[Cc]ontact\s*[Ii]nfo.*$", "", cl_raw).strip()
            cl_raw = re.sub(r"[\s\-_–—·•|:;.,]+$", "", cl_raw).strip()
            cand = clean_company_name(cl_raw)
            if cand and is_valid_company_name(cand) and not is_valid_location(cand):
                se = classify_semantic_entity(cand)
                if se.get("entity_type") == "COMPANY" and se.get("confidence", 0) >= 0.85:
                    return cand

        # Pass 3: General fallback
        for line in lines:
            if not line or cls.is_ui_noise(line) or "|" in line:
                continue
            cl_raw = re.sub(r"\s*\+\s*\d+\s*(?:more)?\b.*$", "", line, flags=re.IGNORECASE).strip()
            cl_raw = re.sub(r"\s*[-–—·•|,.:/\\]+\s*[Cc]ontact\s*[Ii]nfo.*$", "", cl_raw).strip()
            cl_raw = re.sub(r"[\s\-_–—·•|:;.,]+$", "", cl_raw).strip()
            cand = clean_company_name(cl_raw)
            if cand and is_valid_company_name(cand) and not is_plausible_title(cand) and not is_valid_location(cand):
                return cand
        return None

    @classmethod
    def extract_canonical_profile_url(cls, raw_url: Optional[str], platform: str = "LINKEDIN") -> Tuple[Optional[str], float]:
        """
        Normalizes candidate profile URL into a canonical identifier.
        """
        if not raw_url:
            return None, 0.0

        u = raw_url.strip()
        parsed = urllib.parse.urlparse(u)
        path = parsed.path

        if "linkedin.com" in parsed.netloc or platform == "LINKEDIN":
            m = re.search(r"^/in/([a-zA-Z0-9_\-\u00C0-\u017F%]+)", path)
            if m:
                slug = m.group(1).rstrip("/")
                return f"https://www.linkedin.com/in/{slug}", 1.0

        if "github.com" in parsed.netloc:
            parts = [p for p in path.split("/") if p]
            if len(parts) == 1:
                return f"https://github.com/{parts[0]}", 0.98

        if "zoominfo.com" in parsed.netloc:
            clean = u.split("?")[0].rstrip("/")
            return clean, 0.95

        if "apollo.io" in parsed.netloc:
            clean = u.split("?")[0].rstrip("/")
            return clean, 0.95

        return None, 0.0
