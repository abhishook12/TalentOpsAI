from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional
from ..database import get_db
from ..services.auth_service import get_current_user_from_request
from ..config import is_primary_admin
from ..models.auth_models import User
from ..models.models import Company

router = APIRouter()

class CompanyCreate(BaseModel):
    company_name: str
    industry: Optional[str] = None
    location: Optional[str] = None
    website: Optional[str] = None
    email_pattern: Optional[str] = None
    notes: Optional[str] = None
    is_active: Optional[bool] = True
    is_tracked: Optional[bool] = False

class CompanyUpdate(BaseModel):
    company_name: Optional[str] = None
    industry: Optional[str] = None
    location: Optional[str] = None
    website: Optional[str] = None
    email_pattern: Optional[str] = None
    notes: Optional[str] = None
    is_active: Optional[bool] = None
    is_tracked: Optional[bool] = None

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from sqlalchemy import func, case
from ..models.models import Recruiter

from ..services.recruiter_store import recruiter_store

from .analytics import analytics_cache, DOMAIN_DISPLAY_NAMES, invalidate_company_analytics_cache

@router.get("")
@router.get("/")
def get_companies(
    response: Response,
    page: Optional[int] = Query(None, ge=1),
    skip: int = 0, 
    limit: int = Query(50, ge=1, le=100), 
    state: Optional[str] = None,
    company_id: Optional[int] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
):
    if page is not None:
        skip = (page - 1) * limit
    cache_key = f"comp_list_{skip}_{limit}_{state or ''}_{company_id or ''}_{search or ''}"
    cached = analytics_cache.get(cache_key)
    if cached is not None:
        response.headers["X-Total-Count"] = str(cached.get("total_count", 0))
        return cached.get("items", [])

    query = db.query(Company).filter(Company.is_active == True, Company.merged_into_id.is_(None))
    
    if company_id:
        query = query.filter(Company.company_id == company_id)
    if search:
        from sqlalchemy import or_
        from ..utils.company_identity import company_key, company_stem
        s_term = search.strip()
        s_key = company_key(s_term)
        s_stem = company_stem(s_term)
        search_conds = [
            Company.company_name.ilike(f"%{s_term}%"),
            Company.primary_domain.ilike(f"%{s_term}%"),
            Company.canonical_name.ilike(f"%{s_term}%"),
        ]
        if s_key:
            search_conds.append(Company.normalized_key.ilike(f"%{s_key}%"))
        if s_stem:
            search_conds.append(Company.normalized_stem.ilike(f"%{s_stem}%"))
        query = query.filter(or_(*search_conds))
    if state:
        abbr = normalize_state(state)
        if abbr:
            query = query.filter(Company.state == abbr)
            
    total_count = query.count()
    response.headers["X-Total-Count"] = str(total_count)
    
    results = query.offset(skip).limit(limit).all()
    
    # Fast targeted recruiter counts from DuckDB and PostgreSQL for the returned page
    company_ids = [r.company_id for r in results]
    counts_map = recruiter_store.company_recruiter_counts_for_companies(results)
    
    # Also fetch live PostgreSQL recruiter counts for these companies
    pg_counts = {}
    if company_ids:
        from sqlalchemy import func as sqlfunc
        for cid, cnt in db.query(Recruiter.company_id, sqlfunc.count(Recruiter.recruiter_id)).filter(
            Recruiter.company_id.in_(company_ids),
            Recruiter.is_active == True
        ).group_by(Recruiter.company_id).all():
            pg_counts[cid] = cnt
    
    items = [
        {
            "company_id": r.company_id,
            "company_name": r.company_name,
            "primary_domain": r.primary_domain,
            "website": r.website,
            "logo_url": r.logo_url,
            "location": r.location,
            "industry": r.industry,
            "state": r.state,
            "is_tracked": r.is_tracked or False,
            "total_recruiters": counts_map.get(r.company_id, 0) + pg_counts.get(r.company_id, 0),
            "active_recruiters": counts_map.get(r.company_id, 0) + pg_counts.get(r.company_id, 0)
        } for r in results
    ]
    analytics_cache.set(cache_key, {"total_count": total_count, "items": items}, ttl=60)
    return items

@router.get("/search")
def search_companies(
    response: Response,
    query: Optional[str] = Query(None, description="Search company name"),
    q: Optional[str] = Query(None, description="Alternative query param"),
    state: Optional[str] = Query(None, description="State filter"),
    limit: int = Query(50, ge=1, le=500),
    skip: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    from sqlalchemy import or_
    from ..models.data_quality_models import CompanyAlias
    from ..utils.company_identity import company_key, company_stem, company_similarity, clean_domain_value

    search_term = (query or q or "").strip()
    active_companies = recruiter_store.company_directory(search_term, state)

    # Also merge canonical PostgreSQL Company + CompanyAlias matches so aliases/typos resolve
    if search_term:
        q_key = company_key(search_term)
        q_stem = company_stem(search_term)
        q_dom = clean_domain_value(search_term.lstrip("@"))
        pg_q = db.query(Company).filter(
            Company.merged_into_id.is_(None),
            Company.is_active == True,  # noqa: E712
        )
        filters = [Company.company_name.ilike(f"%{search_term}%")]
        if q_key:
            filters.append(Company.normalized_key == q_key)
            filters.append(Company.normalized_key.ilike(f"%{q_key}%"))
            alias_cids = db.query(CompanyAlias.company_id).filter(
                CompanyAlias.company_id.isnot(None),
                or_(
                    CompanyAlias.normalized_alias == q_key,
                    CompanyAlias.alias.ilike(f"%{search_term}%"),
                ),
            )
            filters.append(Company.company_id.in_(alias_cids))
        if q_stem:
            filters.append(Company.normalized_stem.ilike(f"%{q_stem}%"))
        if q_dom:
            filters.append(Company.primary_domain.ilike(f"%{q_dom}%"))

        pg_matches = pg_q.filter(or_(*filters)).limit(100).all()
        # Add bounded fuzzy hits if exact/key didn't return enough
        if len(pg_matches) < 10 and q_key and len(q_key) >= 4:
            fuzzy_pool = pg_q.filter(Company.normalized_key.ilike(f"{q_key[:3]}%")).limit(80).all()
            seen_cids = {c.company_id for c in pg_matches}
            for cand in fuzzy_pool:
                if cand.company_id not in seen_cids and company_similarity(search_term, cand.canonical_name or cand.company_name) >= 0.80:
                    pg_matches.append(cand)
                    seen_cids.add(cand.company_id)

        if pg_matches:
            pg_counts = recruiter_store.company_recruiter_counts_for_companies(pg_matches)
            existing_ids = {str(item.get("company_id")) for item in active_companies if item.get("company_id") is not None}
            for c in pg_matches:
                if state and (c.state or "").upper() != state.strip().upper():
                    continue
                if str(c.company_id) not in existing_ids:
                    active_companies.insert(0, {
                        "company_id": c.company_id,
                        "company_key": c.normalized_key or str(c.company_id),
                        "company_name": c.canonical_name or c.company_name,
                        "canonical_name": c.canonical_name or c.company_name,
                        "primary_domain": c.primary_domain,
                        "logo_url": c.logo_url,
                        "state": c.state,
                        "industry": c.industry,
                        "total_recruiters": pg_counts.get(c.company_id, 0),
                    })
                    existing_ids.add(str(c.company_id))

    total_count = len(active_companies)
    response.headers["X-Total-Count"] = str(total_count)
    return active_companies[skip:skip+limit]


@router.get("/{company_id}")
def get_company(company_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    c = db.query(Company).filter(Company.company_id == company_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Company not found")
    
    from sqlalchemy import func as sqlfunc
    counts_map = recruiter_store.company_recruiter_counts_for_companies([c])
    pg_count = db.query(sqlfunc.count(Recruiter.recruiter_id)).filter(
        Recruiter.company_id == company_id,
        Recruiter.is_active == True
    ).scalar() or 0
    
    c_dict = {col.name: getattr(c, col.name) for col in c.__table__.columns}
    c_dict["total_recruiters"] = counts_map.get(company_id, 0) + pg_count
    c_dict["active_recruiters"] = counts_map.get(company_id, 0) + pg_count
    return c_dict

from ..utils.state_mapper import normalize_state

from ..services.auth_service import require_role

@router.post("/", status_code=201)
def create_company(data: CompanyCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..services.company_canonical_service import resolve_or_create_company
    c_data = data.dict()
    state = normalize_state(c_data.get('location'))
    comp, _ = resolve_or_create_company(
        db,
        raw_company_name=c_data.get("company_name"),
        website=c_data.get("website"),
        location=c_data.get("location"),
        industry=c_data.get("industry"),
        state=state,
        data_source="manual",
        user_id=current_user.id,
        auto_commit=False,
    )
    if not comp:
        raise HTTPException(status_code=400, detail="Valid company name required")
    if c_data.get("email_pattern") and not comp.email_pattern:
        comp.email_pattern = c_data["email_pattern"]
    if c_data.get("notes") and not comp.notes:
        comp.notes = c_data["notes"]
    if c_data.get("is_tracked"):
        comp.is_tracked = True
    db.commit()
    try:
        from ..services.sync_layer import sync_manager
        sync_manager.request_sync()
    except Exception:
        pass
    db.refresh(comp)
    return comp

@router.put("/{company_id}")
def update_company(company_id: int, data: CompanyUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):

    is_admin = is_primary_admin(current_user.email) or (current_user.role and current_user.role.name.lower() in ("admin", "superadmin"))
    if not is_admin:
        raise HTTPException(status_code=403, detail="Read-only access: Cannot modify global company database")
    c = db.query(Company).filter(Company.company_id == company_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Company not found")
        
    update_data = data.dict(exclude_unset=True)
    for key, value in update_data.items():
        setattr(c, key, value)
        
    if 'location' in update_data:
        c.state = normalize_state(c.location) if c.location else None
        
    db.commit()
    db.refresh(c)
    return c

@router.delete("/{company_id}")
def delete_company(company_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):

    is_admin = is_primary_admin(current_user.email) or (current_user.role and current_user.role.name.lower() in ("admin", "superadmin"))
    if not is_admin:
        raise HTTPException(status_code=403, detail="Read-only access: Cannot modify global company database")
    c = db.query(Company).filter(Company.company_id == company_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Company not found")
    c.is_active = False
    db.commit()
    return {"message": "Company deleted"}

import re
import requests
from html import unescape
from urllib.parse import quote_plus
from sqlalchemy import func
from ..models.models import Recruiter

NAME_SPLIT_RE = re.compile(r"[-|—]+| at | - ")
LIKELY_NAME_RE = re.compile(r"^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+$")
LINKEDIN_PROFILE_RE = re.compile(r'https://(?:[a-z]{2}\.)?linkedin\.com/in/[^/"\s]+/?')

def normalize_name(value: str) -> str:
    value = unescape(value or "")
    value = re.sub(r"\s+", " ", value).strip()
    return value

def normalize_company(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (value or "").lower())

def extract_candidate_name(text: str, company_name: str) -> str:
    if not text: return None
    cleaned = re.sub(r"<[^>]+>", " ", unescape(text))
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned: return None
    
    parts = NAME_SPLIT_RE.split(cleaned)
    blocked = {"linkedin", "profiles", "profile", "recruiter", "recruiting", "talent acquisition", "duckduckgo", "people", "search"}
    company_normalized = normalize_company(company_name)
    
    for part in parts:
        candidate = normalize_name(part)
        if not candidate or len(candidate) < 5 or len(candidate) > 60: continue
        lower = candidate.lower()
        if any(f in lower for f in blocked): continue
        if normalize_company(candidate) == company_normalized: continue
        words = candidate.split()
        if len(words) < 2 or len(words) > 4: continue
        if not LIKELY_NAME_RE.match(candidate): continue
        return candidate
    return None

@router.post("/{company_id}/discovery")
def run_discovery_scan(company_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    company = db.query(Company).filter(Company.company_id == company_id).first()
    if not company:
        raise HTTPException(404, "Company not found")
        
    query = f"site:linkedin.com/in \"{company.company_name}\" recruiter"
    url = f"https://html.duckduckgo.com/html/?q={quote_plus(query)}"
    
    try:
        resp = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=15)
        resp.raise_for_status()
    except Exception as e:
        raise HTTPException(500, f"Search failed: {str(e)}")
        
    html = resp.text
    names = []
    seen = set()
    
    link_matches = LINKEDIN_PROFILE_RE.findall(html)
    for link in link_matches[:10]:
        slug = link.rstrip("/").split("/")[-1]
        slug = re.sub(r"[-_]+", " ", slug)
        slug = " ".join(w.capitalize() for w in slug.split() if w)
        candidate = extract_candidate_name(slug, company.company_name)
        if candidate and candidate.lower() not in seen:
            seen.add(candidate.lower())
            names.append(candidate)
            
    title_matches = re.findall(r'<a[^>]*class="[^"]*result__a[^"]*"[^>]*>(.*?)</a>', html, flags=re.I | re.S)
    for title in title_matches[:10]:
        candidate = extract_candidate_name(title, company.company_name)
        if candidate and candidate.lower() not in seen:
            seen.add(candidate.lower())
            names.append(candidate)
            
    # Deduplicate against DB
    new_names = []
    for name in names:
        exists = db.query(Recruiter).filter(
            func.lower(func.trim(Recruiter.recruiter_name)) == name.lower().strip(),
            Recruiter.company_id == company.company_id,
            Recruiter.merged_into_id.is_(None),
        ).first()
        if not exists:
            new_names.append(name)
            
    # Insert new ones
    for name in new_names:
        r = Recruiter(
            recruiter_name=name,
            company_name_raw=company.canonical_name or company.company_name,
            company_id=company.company_id,
            email_status="missing",
            is_deliverable=False,
            data_source="ui_discovery"
        )
        db.add(r)
    
    db.commit()
    
    return {
        "scanned": True,
        "total_found": len(names),
        "new_names_found": new_names
    }
