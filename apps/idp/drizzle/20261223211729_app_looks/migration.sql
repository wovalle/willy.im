-- How each app looks at its door, and two names: "bender" and "invoices" were
-- lowercase. Ink lives in Bender, so it is Ink only at its own address.
UPDATE `oauth_client` SET `name` = 'Bender', `icon` = 'https://idp.willy.im/icons/bender.svg',
  `metadata` = json_set(`metadata`, '$.color', '#31405f', '$.sites', json('[{"host":"ink.willy.im","name":"Ink","icon":"https://idp.willy.im/icons/ink.svg","color":"#2447c4"}]'))
WHERE json_extract(`metadata`, '$.app') = 'bender';
--> statement-breakpoint
UPDATE `oauth_client` SET `name` = 'Invoices', `icon` = 'https://idp.willy.im/icons/invoices.svg',
  `metadata` = json_set(`metadata`, '$.color', '#0d6e68')
WHERE json_extract(`metadata`, '$.app') = 'invoices';
--> statement-breakpoint
UPDATE `oauth_client` SET `icon` = 'https://idp.willy.im/icons/kasso.svg',
  `metadata` = json_set(`metadata`, '$.color', '#6a1f55')
WHERE json_extract(`metadata`, '$.app') = 'kasso';
--> statement-breakpoint
UPDATE `oauth_client` SET `icon` = 'https://idp.willy.im/icons/luchy.svg',
  `metadata` = json_set(`metadata`, '$.color', '#4a2c1d')
WHERE json_extract(`metadata`, '$.app') = 'luchy';
--> statement-breakpoint
UPDATE `oauth_client` SET `icon` = 'https://idp.willy.im/icons/lagom.svg',
  `metadata` = json_set(`metadata`, '$.color', '#8a3a24')
WHERE json_extract(`metadata`, '$.app') = 'lagom';
