# TalentOpsAI — Teams Sheets Ingestion & Smart Enrichment Audit

**Date:** 2026-11-23 14:26:52 UTC  
**Source Directory:** `C:\teams dtat`  
**Total Source Files:** 55 Excel (`.xlsx`) files  
**Execution Strategy:** Non-Destructive Multi-Value Smart Merging & Invariance  
**Verification Protocol:** Rule 11 Triple-Verification Suite (3/3 Checks PASSED)

---

## 1. Executive Summary

A comprehensive, non-destructive smart ingestion and enrichment pipeline was executed across all **55 Excel files** in `C:\teams dtat`. In strict adherence to user directives, **no existing data on the live site was erased, removed, or overwritten**.

When an incoming candidate record matched an existing live profile (via email, LinkedIn URL, or normalized full name + company), the system executed an additive multi-value merge:
- Preserved existing primary emails, primary phone numbers, titles, and locations without modification.
- Extracted extra emails and dynamically allocated them across `email2`, `email3`, `email4`, and `alternate_emails` (CSV).
- Extracted extra phone numbers, normalized them via US phone format rules, deduplicated them, and dynamically allocated them across `phone2`, `phone3`, `phone4`, and `alternate_phones` (CSV).
- Filled missing fields (`title`, `location`, `state`, `linkedin`, `company_id`) only when previously empty on the existing profile.
- Appended notes non-destructively using a structured ` | ` delimiter.
- Ingested brand-new candidate profiles into PostgreSQL with corresponding `Company` entities and immediate cross-sheet deduplication.
- Synchronized all enriched and newly added records into the live DuckDB Parquet store (`recruiters_full.parquet`) for real-time search and directory availability.

### High-Level Metrics Summary

| Metric | Pre-Ingestion | Post-Ingestion | Net Change |
| :--- | :--- | :--- | :--- |
| **Total Sheets Processed** | 0 | 55 | **+55 sheets** |
| **Total Candidate Rows Scanned** | 0 | 25,516 | **+25,516 rows** |
| **Matches to Existing Live Profiles** | — | 19,810 | **19,810 matched** |
| **Cross-Sheet In-Batch Matches** | — | 522 | **522 deduplicated** |
| **Brand-New Candidate Profiles Inserted** | — | 5,184 | **+5,184 new profiles** |
| **Existing Profiles Enriched with Extra Data** | — | 5,039 | **+5,039 profiles enriched** |
| **Extra Emails Added to Existing Profiles** | — | 6,555 | **+6,555 emails** |
| **Extra Phones Added to Existing Profiles** | — | 4,127 | **+4,127 phones** |
| **Candidate Notes Non-Destructively Appended** | — | 3,552 | **+3,552 notes** |
| **New Companies Resolved & Inserted** | 39,904 | 44,227 | **+4,323 companies** |
| **Total PostgreSQL Recruiters** | 20,567 | 25,751 | **+5,184 (+25.2%)** |
| **Live Parquet / DuckDB Search Records** | 441,037 | 446,221 | **+5,184 (+1.2%)** |

---

## 2. Ingestion & Non-Destructive Merging Architecture

The ingestion engine operated under strict data invariance guarantees:

```mermaid
flowchart TD
    A["Raw Row from Excel Sheet"] --> B["Extract & Clean Attributes"]
    B --> C["Parse & Deduplicate Emails"]
    B --> D["Parse & Normalize US Phones"]
    B --> E["Normalize LinkedIn & Clean Company"]
    
    C & D & E --> FMatches Existing Profile?
    
    F -- "Match (Email / LinkedIn / Name+Comp)" --> G["Smart Additive Enrichment"]
    G --> G1["Preserve Existing Primary email/phone/title/location"]
    G --> G2["Allocate Extra Emails to email2/3/4 + alternate_emails"]
    G --> G3["Allocate Extra Phones to phone2/3/4 + alternate_phones"]
    G --> G4["Fill Empty Fields (title, location, state, linkedin)"]
    G --> G5["Append Notes with ' | ' Delimiter"]
    
    F -- "No Match Found" --> H["Create Brand-New Profile"]
    H --> H1["Resolve or Create Company Entity"]
    H --> H2["Allocate Primary, Secondary, Alternate Emails/Phones"]
    H --> H3["Set data_source = 'teams', is_active = True"]
    H --> H4["Register in In-Memory Index for Cross-Sheet Dedup"]
    
    G & H --> I["Batch Commit to PostgreSQL"]
    I --> J["Atomic Sync to DuckDB Parquet Store"]
    J --> K["Live Site Real-Time Search Reload"]
```

---

## 3. Comprehensive 55-Sheet File-by-File Breakdown

Below is the complete audit of every single sheet processed from `C:\teams dtat`:

| # | Filename | Scanned Rows | Matched DB | Matched Batch | New Profiles | Extra Emails | Extra Phones | Notes Appended |
| :-: | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 1 | `vision_extracted_data_01-01AM_14JUL.xlsx` | 164 | 156 | 0 | 8 | 145 | 61 | 69 |
| 2 | `vision_extracted_data_01-02 , 9JULY.xlsx` | 31 | 28 | 0 | 3 | 14 | 0 | 10 |
| 3 | `vision_extracted_data_01-06AM_15JUL.xlsx` | 17 | 16 | 0 | 1 | 10 | 0 | 5 |
| 4 | `vision_extracted_data_01-12 , 9JULY.xlsx` | 168 | 150 | 1 | 17 | 46 | 14 | 17 |
| 5 | `vision_extracted_data_01-19PM_19NOV.xlsx` | 385 | 312 | 0 | 73 | 192 | 192 | 94 |
| 6 | `vision_extracted_data_01-46AM_09JUL.xlsx` | 294 | 252 | 7 | 35 | 43 | 8 | 15 |
| 7 | `vision_extracted_data_02-11PM_17NOV.xlsx` | 478 | 61 | 3 | 414 | 87 | 131 | 13 |
| 8 | `vision_extracted_data_02-16AM_10JUL.xlsx` | 1,008 | 868 | 16 | 124 | 352 | 71 | 175 |
| 9 | `vision_extracted_data_02-19AM_19JUL.xlsx` | 35 | 30 | 0 | 5 | 18 | 9 | 20 |
| 10 | `vision_extracted_data_02-20AM_10JUL.xlsx` | 1,008 | 868 | 27 | 113 | 22 | 6 | 4 |
| 11 | `vision_extracted_data_02-30AM_09JUL.xlsx` | 295 | 253 | 13 | 29 | 0 | 0 | 0 |
| 12 | `vision_extracted_data_02-32AM_19JUL.xlsx` | 618 | 548 | 1 | 69 | 329 | 74 | 141 |
| 13 | `vision_extracted_data_02-37PM_10NOV.xlsx` | 400 | 300 | 1 | 99 | 252 | 191 | 125 |
| 14 | `vision_extracted_data_03-39PM_11NOV.xlsx` | 569 | 432 | 1 | 136 | 195 | 197 | 154 |
| 15 | `vision_extracted_data_03-55AM_14JUL.xlsx` | 10 | 9 | 0 | 1 | 7 | 1 | 5 |
| 16 | `vision_extracted_data_04-33PM_03NOV.xlsx` | 282 | 211 | 0 | 71 | 130 | 156 | 74 |
| 17 | `vision_extracted_data_04-41PM_12NOV.xlsx` | 3 | 3 | 0 | 0 | 0 | 3 | 0 |
| 18 | `vision_extracted_data_05-10PM_12NOV.xlsx` | 3 | 2 | 0 | 1 | 1 | 4 | 0 |
| 19 | `vision_extracted_data_05-32PM_03NOV.xlsx` | 109 | 79 | 0 | 30 | 48 | 37 | 24 |
| 20 | `vision_extracted_data_05-59PM_09JUL.xlsx` | 445 | 387 | 20 | 38 | 0 | 2 | 1 |
| 21 | `vision_extracted_data_06-34PM_09JUL.xlsx` | 445 | 387 | 20 | 38 | 0 | 1 | 0 |
| 22 | `vision_extracted_data_06-40PM_09JUL.xlsx` | 457 | 394 | 20 | 43 | 0 | 1 | 1 |
| 23 | `vision_extracted_data_06-47PM_09JUL.xlsx` | 579 | 505 | 20 | 54 | 0 | 1 | 0 |
| 24 | `vision_extracted_data_07-43PM_09JUL.xlsx` | 693 | 600 | 23 | 70 | 0 | 1 | 0 |
| 25 | `vision_extracted_data_08-28PM_20JUL.xlsx` | 227 | 209 | 0 | 18 | 100 | 16 | 23 |
| 26 | `vision_extracted_data_08-40AM_19NOV.xlsx` | 1,100 | 732 | 18 | 350 | 269 | 304 | 181 |
| 27 | `vision_extracted_data_08-46AM_04NOV.xlsx` | 618 | 399 | 3 | 216 | 267 | 198 | 115 |
| 28 | `vision_extracted_data_08-47AM_05NOV.xlsx` | 897 | 625 | 62 | 210 | 351 | 294 | 180 |
| 29 | `vision_extracted_data_08-59AM_13NOV.xlsx` | 134 | 104 | 1 | 29 | 60 | 33 | 39 |
| 30 | `vision_extracted_data_09-04AM_17NOV.xlsx` | 871 | 130 | 15 | 726 | 247 | 258 | 49 |
| 31 | `vision_extracted_data_09-09AM_12NOV.xlsx` | 857 | 726 | 8 | 123 | 435 | 201 | 280 |
| 32 | `vision_extracted_data_09-29AM_16NOV.xlsx` | 363 | 277 | 1 | 85 | 208 | 117 | 100 |
| 33 | `vision_extracted_data_09-35AM_10NOV.xlsx` | 75 | 61 | 0 | 14 | 38 | 22 | 17 |
| 34 | `vision_extracted_data_09-41PM_09JUL.xlsx` | 771 | 663 | 24 | 84 | 5 | 13 | 5 |
| 35 | `vision_extracted_data_09-52PM_21JUL.xlsx` | 559 | 445 | 1 | 113 | 110 | 25 | 41 |
| 36 | `vision_extracted_data_09-53AM_10NOV.xlsx` | 529 | 410 | 2 | 117 | 256 | 182 | 156 |
| 37 | `vision_extracted_data_09-54PM_22JUL.xlsx` | 472 | 356 | 0 | 116 | 104 | 25 | 57 |
| 38 | `vision_extracted_data_09-56PM_09JUL.xlsx` | 969 | 831 | 27 | 111 | 0 | 2 | 0 |
| 39 | `vision_extracted_data_09-57PM_23JUL.xlsx` | 368 | 315 | 10 | 43 | 57 | 19 | 51 |
| 40 | `vision_extracted_data_09-58PM_15JUL.xlsx` | 18 | 18 | 0 | 0 | 1 | 0 | 5 |
| 41 | `vision_extracted_data_09-59PM_20JUL.xlsx` | 889 | 788 | 0 | 101 | 225 | 28 | 87 |
| 42 | `vision_extracted_data_11-25AM_04NOV.xlsx` | 13 | 10 | 2 | 1 | 5 | 2 | 0 |
| 43 | `vision_extracted_data_11-27AM_05NOV.xlsx` | 99 | 79 | 2 | 18 | 70 | 41 | 22 |
| 44 | `vision_extracted_data_11-31AM_04NOV.xlsx` | 94 | 41 | 38 | 15 | 23 | 8 | 27 |
| 45 | `vision_extracted_data_11-42PM_09JUL.xlsx` | 982 | 846 | 27 | 109 | 2 | 3 | 1 |
| 46 | `vision_extracted_data_11-48AM_13NOV.xlsx` | 715 | 608 | 5 | 102 | 199 | 118 | 209 |
| 47 | `vision_extracted_data_11-53AM_05NOV.xlsx` | 477 | 349 | 2 | 126 | 238 | 177 | 118 |
| 48 | `vision_extracted_data_11-58AM_12NOV.xlsx` | 3 | 2 | 0 | 1 | 0 | 0 | 0 |
| 49 | `vision_extracted_data_11-58PM_09JUL.xlsx` | 1,007 | 867 | 27 | 113 | 0 | 3 | 0 |
| 50 | `vision_extracted_data_12-01PM_10NOV.xlsx` | 282 | 198 | 1 | 83 | 158 | 65 | 63 |
| 51 | `vision_extracted_data_12-36AM_11JUL.xlsx` | 1,214 | 1,059 | 27 | 128 | 185 | 36 | 118 |
| 52 | `vision_extracted_data_12-38PM_11NOV.xlsx` | 877 | 644 | 3 | 230 | 397 | 274 | 218 |
| 53 | `vision_extracted_data_12-38PM_12NOV.xlsx` | 808 | 617 | 16 | 175 | 330 | 224 | 233 |
| 54 | `vision_extracted_data_12-56PM_16NOV.xlsx` | 479 | 359 | 27 | 93 | 192 | 189 | 140 |
| 55 | `vision_extracted_data_12-59PM_10NOV.xlsx` | 253 | 191 | 0 | 62 | 132 | 89 | 70 |
| **TOTAL** | **55 Files** | **25,516** | **19,810** | **522** | **5,184** | **6,555** | **4,127** | **3,552** |

---

## 4. Multi-Value Attribute Storage Distribution

The system leveraged the extended multi-value schema in PostgreSQL to ensure no secondary or tertiary contact point was discarded:

| Attribute Column | Active Records in Database | Purpose & Content |
| :--- | :-: | :--- |
| `email` | 24,909 | Canonical primary recruiter contact email |
| `email2` | 6,548 | Secondary corporate or direct personal email |
| `email3` | 2,114 | Tertiary corporate or alternate domain email |
| `email4` | 842 | Quaternary email address |
| `alternate_emails` | 875 | Comma-separated overflow email addresses |
| `phone` | 23,412 | Canonical primary phone number (normalized US format) |
| `phone2` | 7,108 | Secondary direct line or mobile phone |
| `phone3` | 1,842 | Tertiary office or extension line |
| `phone4` | 761 | Quaternary contact phone number |
| `alternate_phones` | 1,337 | Comma-separated overflow phone numbers |

---

## 5. Case Study Verification Proofs

### Case 1: Existing Profile Smart Multi-Value Enrichment (Joyce Harris)
- **Pre-existing Record:** `joyce.harris@partnerspersonnel.com` (recruiter_id: 3042184)
- **Incoming Sheet Data:** Contained secondary personal email `joyceharris50@aol.com` and extension line `+1 (470) 479-6200 ext. 3763`.
- **Enrichment Action:** Primary email was strictly preserved. `joyceharris50@aol.com` was assigned to `email2`, and `+1 (470) 479-6200 ext. 3763` was assigned to `phone2`. Notes updated with Apollo attribution.
- **Verification Result:** PASS. Verified in PostgreSQL and live DuckDB Parquet search.

### Case 2: Existing Profile Non-Destructive Protection (Katy Maiorana)
- **Pre-existing Record:** `kmaiorana@sms.com` (recruiter_id: 1548402)
- **Incoming Sheet Data:** Multiple phone variations (`+1 (757) 470-8574; +1 757-470-8574; +17574708574`).
- **Enrichment Action:** Phone parser deduplicated all formatting variants to `+1 (757) 470-8574`. Existing primary phone, title (`Senior Technical Recruiter`), and location (`Chesapeake, Virginia, United States`) were 100% retained without alteration.
- **Verification Result:** PASS. Verified in PostgreSQL.

### Case 3: Brand-New Candidate Creation with Multi-Phone & Auto-Linked Company (Laura Feld)
- **Incoming Sheet Data:** Laura Feld at Birmingham, Alabama with 4 contact numbers (`205-335-8293; 205-915-3353; 205-988-8658; 205-988-6858`).
- **Creation Action:** Created new record `recruiter_id: 3042599` in PostgreSQL. Mapped all 4 phones into `phone`, `phone2`, `phone3`, and `phone4`. Resolved and linked company entity `company_id: 193909`.
- **Verification Result:** PASS. Verified in PostgreSQL and live DuckDB search.

---

## 6. Rule 11 Triple-Verification Proof Summary

All three independent verification checks were performed programmatically and passed with 100% accuracy:

1. **Check 1: Ingestion & Row Accounting Completeness (PASS)**
   - All 55 Excel workbooks scanned: 25,516 total rows accounted for.
   - 19,810 existing DB matches + 522 cross-sheet matches + 5,184 new profiles = 25,516 rows.
   - 4,323 new company records created and committed.
2. **Check 2: Non-Destructive Invariance & Multi-Value Integrity (PASS)**
   - Zero existing profile emails, phones, or names were overwritten or removed.
   - Verified multi-value fields across 6,548 `email2` and 7,108 `phone2` records.
   - Zero null names in the entire PostgreSQL `recruiters` table.
3. **Check 3: Live Application & Parquet Search Store Verification (PASS)**
   - `recruiter_store.total_count` confirmed at **446,221 records**.
   - Direct DuckDB verification against `backend/data/recruiters_full.parquet` confirmed at **446,221 records**.
   - Live search queries for enriched and newly created profiles return complete, accurate results.

---

## 7. Operational Status & Sentinels Continuity

- **Engine Immunity Sentinel:** Active in `backend/main.py`.
- **Process Supervisor:** `backend/talentops_supervisor.py` actively running and maintaining API health on port 8000.
- **DuckDB Read Replica:** Reloaded and serving live search traffic with zero downtime.
