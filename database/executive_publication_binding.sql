-- Candidate only: private evidence binding; not a publication authorization.
-- Apply only after integration with explicit combined review and readiness checks.
CREATE FUNCTION public.rose_exec_publication_binding(p_campaign uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
SELECT jsonb_build_object('revision',c.product->>'source_updated_at','image',i.output,'affiliate',f.output,'artwork_version',to_jsonb(o)->>'version','reference_version',to_jsonb(ro)->>'version','artwork_updated',o.updated_at,'reference_updated',ro.updated_at,'artwork_id',o.id,'reference_id',ro.id,'artwork_provenance',a.source_note,'reference_provenance',r.source_note)
FROM public.rose_exec_campaigns c
JOIN public.shopping_offers p ON p.id=c.product_id AND p.category<>'codes' AND p.updated_at=(c.product->>'source_updated_at')::timestamptz
JOIN public.rose_exec_tasks i ON i.campaign_id=c.id AND i.kind='image' AND i.status='done'
JOIN public.rose_exec_tasks f ON f.campaign_id=c.id AND f.kind='affiliate' AND f.status='done'
JOIN public.rose_exec_assets a ON a.id::text=i.output->>'asset_id' AND a.kind='campaign_image' AND a.campaign_id=c.id AND a.source_revision=p.updated_at
JOIN public.rose_exec_assets r ON r.id=a.reference_id AND r.kind='likeness'
JOIN storage.objects o ON o.bucket_id='rose-executive-assets' AND o.name=a.object_path
JOIN storage.objects ro ON ro.bucket_id=o.bucket_id AND ro.name=r.object_path
JOIN storage.buckets b ON b.id=o.bucket_id AND b.public=false
WHERE c.id=p_campaign AND c.status<>'archived' AND f.output->>'verification_method'='administrator_attestation'
AND f.output->>'url' ~* '^https://([a-z0-9-]+[.])?shopmy[.]us/[^[:space:]]+$'
AND length(trim(f.output->>'evidence'))>=20 AND length(trim(i.output->>'evidence'))>=20
AND length(trim(a.source_note))>=20 AND length(trim(r.source_note))>=20
$$;
REVOKE ALL ON FUNCTION public.rose_exec_publication_binding(uuid) FROM PUBLIC,anon,authenticated,service_role;
