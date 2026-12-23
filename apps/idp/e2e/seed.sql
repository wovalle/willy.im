-- What the flows start from. The apps are in apps.mjs; their secret is
-- "e2e-app-secret", stored hashed like every client's.

-- Anyone can join Colmado, and it has an MCP server for Claude to ask for.
INSERT INTO oauth_client (id, client_id, client_secret, name, icon, redirect_uris, token_endpoint_auth_method, metadata, created_at, updated_at)
VALUES ('colmado', 'colmado', 'QhE3hswIqItjxeOLYXG0FD9vodOyypdQNEGix8mX12k', 'Colmado', 'https://idp.willy.im/icons/ink.svg', '["http://127.0.0.1:4100/auth/callback"]', 'client_secret_post',
  '{"app":"colmado","allow_signup":true,"permissions":[],"resources":["https://colmado.example/mcp"],"resource_types":[],"color":"#2447c4"}',
  unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO oauth_resource (id, identifier, name, disabled, created_at, updated_at)
VALUES ('colmado-mcp', 'https://colmado.example/mcp', 'https://colmado.example/mcp', 0, unixepoch() * 1000, unixepoch() * 1000);

-- Finca is by invitation, with one waiting per language.
INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
VALUES ('marta', 'Marta Díaz', 'marta@example.com', 1, unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO oauth_client (id, client_id, client_secret, name, icon, redirect_uris, token_endpoint_auth_method, metadata, created_at, updated_at)
VALUES ('finca', 'finca', 'QhE3hswIqItjxeOLYXG0FD9vodOyypdQNEGix8mX12k', 'Finca', 'https://idp.willy.im/icons/kasso.svg', '["http://127.0.0.1:4101/auth/callback"]', 'client_secret_post',
  '{"app":"finca","allow_signup":false,"permissions":[],"resources":[],"resource_types":[],"color":"#6a1f55"}',
  unixepoch() * 1000, unixepoch() * 1000);

INSERT INTO application_invitation (id, application_id, email, role, permissions, product_permissions, token, invited_by_user_id, expires_at, created_at)
VALUES
  ('invite-es', 'finca', 'invite-es@example.com', 'member', '[]', '[]', 'invite-es', 'marta', unixepoch() + 86400, unixepoch()),
  ('invite-en', 'finca', 'invite-en@example.com', 'member', '[]', '[]', 'invite-en', 'marta', unixepoch() + 86400, unixepoch());
