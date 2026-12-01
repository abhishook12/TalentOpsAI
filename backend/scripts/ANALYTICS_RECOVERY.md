# Analytics mirror recovery

Supply `--schema-manifest C:\approved\catalog-schema.json` with the command below. The manifest is an independently operator-approved JSON mapping of every column name to its DuckDB type. Obtain the full mapping using DESCRIBE on a separately verified full catalog or last-known-good mirror. The damaged target must never establish the baseline. Column sets and types must match exactly, including precision. This conservative policy rejects missing columns, extra columns and type changes. Include all application fields as well as the required Analytics state/provenance fields.

Execution on the primary Windows machine is pending. Obtain a separately verified full-catalog Parquet export from the authoritative catalog owner. Confirm its approved row count and schema. The smaller application database cannot establish completeness of the full catalog.

From C:\TalentOpsAI\backend, with the backend virtual environment active, run in PowerShell after setting PYTHONPATH to the backend directory.

```powershell
$env:PYTHONPATH = (Get-Location).Path
python scripts/recover_analytics_mirror.py --source C:\approved\catalog.parquet --target data\recruiters_full.parquet --expected-rows <approved-count>
```

The command preserves the existing file under a unique `.preserved-` name, copies the approved source to a candidate on the target filesystem, validates its Parquet footer, recruiter schema, approved count and state partition, saves a validated last-known-good copy, then promotes using atomic replacement. Replacement failure retains the current file. Coordinate a maintenance window for legacy scripts that bypass the shared writer lock.
