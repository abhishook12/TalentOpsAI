# TalentOpsAI Universal Repository Instructions

Read and follow every rule in `AGENTS.md` before making any change.

Mandatory Limit-Protection Policy (Rules 8, 11, 13):
- Pause or skip any operation that could harm **Supabase** (`350 MB` DB / `700 MB` Storage / `3.5 GB` Egress), **Render** (`512 MB` RAM / `750 hrs/mo`), **Vercel** (`100 GB/mo`), **Resend** (`100/day` system emails only), or **Upstash** free-tier limits.
- Never host large installer binaries (`.exe`, `.zip`, `.msi`) in Supabase Storage or Vercel.
- Never weaken `backend/app/resource_lockdown.py` thresholds or `cloud_credit_saver` in `backend/app/main.py`.
- Never send mass mailing campaigns through Resend.
- Run `npm run check:limits` (or `python scripts/check_limits_policy.py`) before committing or pushing.
- Always respond to the user in simple, plain English.
