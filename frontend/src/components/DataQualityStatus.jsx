export default function DataQualityStatus({ data }) {
  const unavailable = !data || data.data_source === 'unavailable';
  const status = unavailable ? 'Unavailable' : data.is_stale ? 'Stale' : data.source_healthy ? 'Current' : 'Degraded';
  return <div role="status">
    {status} · {data?.data_source || 'unavailable'}
    {data?.generated_at && <span> · Measured {new Date(data.generated_at).toLocaleString()}</span>}
    {data?.degraded_reason && <p>{data.degraded_reason}</p>}
  </div>;
}
