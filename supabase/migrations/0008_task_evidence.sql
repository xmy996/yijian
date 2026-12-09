-- 第二十七阶段：任务线下执行凭证。
-- 照片只保存在私有 bucket；浏览器不直连 Storage，由服务端鉴权后签发短期 URL。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'task-evidence',
  'task-evidence',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
