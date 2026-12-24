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
  '{"app":"finca","allow_signup":false,"permissions":[],"resources":[],"resource_types":[],"color":"#6a1f55"}',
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
