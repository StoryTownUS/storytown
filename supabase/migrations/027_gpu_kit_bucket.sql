-- Cloud GPU setup package ("GPU kit", 2026-11-14). RunPod refuses a rent request over 100 KB, so the kit (~110 KB tar.gz:
-- the pod's boot/install scripts + the app's LTX recipes — NO secrets) no longer rides in the request. The app's server
-- stores it here as kit-<sha256>.tar.gz and gives each rented pod a 24 h signed link + the sha256; the pod refuses a
-- kit that doesn't match. PRIVATE: no policies on purpose — only the server's own service key reads/writes it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gpu-kit', 'gpu-kit', false, 10485760, array['application/gzip'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
