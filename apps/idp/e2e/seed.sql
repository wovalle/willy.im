-- What the flows start from. The apps are in apps.mjs; their secret is
-- "e2e-app-secret", stored hashed like every client's.

-- Anyone can join Colmado, and it has an MCP server for Claude to ask for.
INSERT INTO oauth_client (id, client_id, client_secret, name, icon, redirect_uris, token_endpoint_auth_method, metadata, created_at, updated_at)
VALUES ('colmado', 'colmado', 'QhE3hswIqItjxeOLYXG0FD9vodOyypdQNEGix8mX12k', 'Colmado', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#fff" fill-rule="evenodd" d="M24 3c8 10.5 14.5 17.5 14.5 26a14.5 14.5 0 0 1-29 0C9.5 20.5 16 13.5 24 3zM17.5 25.5a1.7 1.7 0 0 0 0 3.4h13a1.7 1.7 0 0 0 0-3.4zM17.5 32a1.7 1.7 0 0 0 0 3.4h8a1.7 1.7 0 0 0 0-3.4z"/></svg>', '["http://127.0.0.1:4100/auth/callback"]', 'client_secret_post',
  '{"app":"colmado","allow_signup":true,"permissions":[],"resources":["https://colmado.example/mcp"],"resource_types":[],"color":"#2447c4"}',
  unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO oauth_resource (id, identifier, name, disabled, created_at, updated_at)
VALUES ('colmado-mcp', 'https://colmado.example/mcp', 'https://colmado.example/mcp', 0, unixepoch() * 1000, unixepoch() * 1000);

-- Finca is by invitation, with one waiting per language.
INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
VALUES ('marta', 'Marta Díaz', 'marta@example.com', 1, unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO oauth_client (id, client_id, client_secret, name, icon, redirect_uris, token_endpoint_auth_method, metadata, created_at, updated_at)
VALUES ('finca', 'finca', 'QhE3hswIqItjxeOLYXG0FD9vodOyypdQNEGix8mX12k', 'Finca', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="90 89 860 860"><path fill="#fff" d="M210 177h155v278l236-278h187L515 502l316 360H618L365 574v288H210z"/></svg>', '["http://127.0.0.1:4101/auth/callback"]', 'client_secret_post',
  '{"app":"finca","allow_signup":false,"help":"ayuda@finca.example","permissions":[],"resources":[],"resource_types":[],"color":"#6a1f55"}',
  unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO application_invitation (id, application_id, email, role, permissions, product_permissions, token, invited_by_user_id, expires_at, created_at)
VALUES
  ('invite-es', 'finca', 'invite-es@example.com', 'member', '[]', '[]', 'invite-es', 'marta', unixepoch() + 86400, unixepoch()),
  ('invite-en', 'finca', 'invite-en@example.com', 'member', '[]', '[]', 'invite-en', 'marta', unixepoch() + 86400, unixepoch());

-- What people connected: Claude and Claude Code, and a Claude from when each
-- connection registered itself, no longer used.
INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
VALUES
  ('luis', 'Luis Gómez', 'luis@example.com', 1, unixepoch() * 1000, unixepoch() * 1000),
  ('rosa', 'Rosa Núñez', 'rosa@example.com', 1, unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO oauth_client (id, client_id, client_discovery_id, name, uri, redirect_uris, token_endpoint_auth_method, created_at, updated_at)
VALUES
  ('claude', 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'cimd', 'Claude', 'https://claude.ai', '["https://claude.ai/api/mcp/auth_callback"]', 'none', unixepoch() * 1000, unixepoch() * 1000),
  ('claude-code', 'https://claude.ai/oauth/claude-code-client-metadata', 'cimd', 'Claude Code', 'https://claude.ai', '["http://localhost/callback","http://127.0.0.1/callback"]', 'none', unixepoch() * 1000, unixepoch() * 1000),
  ('claude-old', 'claude-old', NULL, 'Claude', NULL, '["https://claude.ai/api/mcp/auth_callback"]', 'none', (unixepoch() - 60 * 86400) * 1000, (unixepoch() - 60 * 86400) * 1000);

INSERT INTO oauth_refresh_token (id, token, client_id, user_id, scopes, expires_at, created_at)
VALUES
  ('t1', 't1', 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'luis', '[]', (unixepoch() + 86400) * 1000, unixepoch() * 1000),
  ('t2', 't2', 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'luis', '[]', (unixepoch() + 86400) * 1000, unixepoch() * 1000),
  ('t3', 't3', 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'rosa', '[]', (unixepoch() + 86400) * 1000, unixepoch() * 1000),
  ('t4', 't4', 'https://claude.ai/oauth/claude-code-client-metadata', 'luis', '[]', (unixepoch() + 86400) * 1000, unixepoch() * 1000),
  ('t5', 't5', 'claude-old', 'rosa', '[]', (unixepoch() - 30 * 86400) * 1000, (unixepoch() - 60 * 86400) * 1000);

-- Someone with a few apps, and someone with none yet (screens.spec.ts).
INSERT INTO oauth_client (id, client_id, client_secret, name, icon, redirect_uris, token_endpoint_auth_method, metadata, created_at, updated_at)
VALUES
  ('taller', 'taller', 'x', 'Taller', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#fff" d="M24 4l17.300 10v20L24 44 6.700 34V14z"/><circle cx="24" cy="24" r="8" fill="#9a3412"/></svg>', '["http://127.0.0.1:4102/auth/callback"]', 'client_secret_post',
   '{"app":"taller","allow_signup":false,"color":"#9a3412"}', unixepoch() * 1000, unixepoch() * 1000),
  ('biblioteca', 'biblioteca', 'x', 'Biblioteca', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#fff" d="M6 9h11v30H6zM19.500 9h9v30h-9z"/><path fill="#ffd66b" d="M30.500 11.500l7.700-2 7.300 28-7.700 2z"/></svg>', '["http://127.0.0.1:4103/auth/callback"]', 'client_secret_post',
   '{"app":"biblioteca","allow_signup":true,"color":"#0d6e68"}', unixepoch() * 1000, unixepoch() * 1000),
  ('radio', 'radio', 'x', 'Radio del Barrio', NULL, '["http://127.0.0.1:4104/auth/callback"]', 'client_secret_post',
   '{"app":"radio","allow_signup":true,"color":"#4a2c1d"}', unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
VALUES
  ('carla-es', 'Carla Peña', 'carla-es@example.com', 1, unixepoch() * 1000, unixepoch() * 1000),
  ('carla-en', 'Carla Peña', 'carla-en@example.com', 1, unixepoch() * 1000, unixepoch() * 1000),
  ('nuevo-es', 'Pedro Marte', 'nuevo-es@example.com', 1, unixepoch() * 1000, unixepoch() * 1000),
  ('nuevo-en', 'Pedro Marte', 'nuevo-en@example.com', 1, unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO application_member (id, application_id, user_id, role, created_at)
SELECT c.id || '-' || u.id, c.id, u.id, CASE WHEN c.id = 'taller' THEN 'admin' ELSE 'member' END, unixepoch()
FROM oauth_client c JOIN user u ON u.id IN ('carla-es', 'carla-en', 'luis')
WHERE c.id IN ('colmado', 'finca', 'taller', 'biblioteca', 'radio');

-- What an app's settings show with things in them: a member with some permissions,
-- workspaces, keys. And Julia, who runs Finca, with an invitation that expired.
UPDATE oauth_client SET metadata = json_set(metadata,
  '$.permissions', json('["orders:read","orders:write","orders:delete","customers:read","customers:write","chat"]'))
WHERE id = 'taller';
UPDATE application_member SET role = 'member', permissions = '["app:read"]',
  product_permissions = '["orders:read","customers:read"]' WHERE application_id = 'taller' AND user_id = 'carla-en';

INSERT INTO organization (id, name, slug, application_id, created_at)
VALUES
  ('norte', 'Taller Norte', 'taller-norte', 'taller', unixepoch() * 1000),
  ('sur', 'Taller del Sur', 'taller-del-sur', 'taller', unixepoch() * 1000);
INSERT INTO member (id, organization_id, user_id, role, created_at)
VALUES ('norte-luis', 'norte', 'luis', 'owner', unixepoch() * 1000), ('norte-carla', 'norte', 'carla-en', 'member', unixepoch() * 1000);

INSERT INTO api_key (id, application_id, name, prefix, key_hash, permissions, created_by_user_id, minted_by_human, last_used_at, created_at)
VALUES ('clave', 'taller', 'Nightly import', 'wim_a1b2c3d4', 'x', '["member:read","member:invite"]', 'luis', 1, unixepoch(), unixepoch());

INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
VALUES
  ('julia-es', 'Julia Reyes', 'julia-es@example.com', 1, unixepoch() * 1000, unixepoch() * 1000),
  ('julia-en', 'Julia Reyes', 'julia-en@example.com', 1, unixepoch() * 1000, unixepoch() * 1000);
INSERT INTO application_member (id, application_id, user_id, role, created_at)
VALUES ('julia-es', 'finca', 'julia-es', 'admin', unixepoch()), ('julia-en', 'finca', 'julia-en', 'admin', unixepoch());
INSERT INTO application_invitation (id, application_id, email, role, permissions, product_permissions, token, invited_by_user_id, expires_at, created_at)
VALUES
  ('vieja-es', 'finca', 'vieja-es@example.com', 'member', '[]', '[]', 'vieja-es', 'julia-es', unixepoch() - 86400, unixepoch() - 8 * 86400),
  ('vieja-en', 'finca', 'vieja-en@example.com', 'member', '[]', '[]', 'vieja-en', 'julia-en', unixepoch() - 86400, unixepoch() - 8 * 86400),
  ('taller-1', 'taller', 'marcos@example.com', 'member', '[]', '[]', 'taller-1', 'luis', unixepoch() + 5 * 86400, unixepoch()),
  ('taller-2', 'taller', 'yolanda@example.com', 'member', '[]', '[]', 'taller-2', 'luis', unixepoch() - 86400, unixepoch() - 8 * 86400);
