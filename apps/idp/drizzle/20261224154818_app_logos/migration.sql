-- Each app's logo moves into its registration, as the SVG itself.
UPDATE `oauth_client` SET `icon` = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 22 22"><g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8V4H8"/><rect x="4" y="8" width="16" height="12" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/></g></svg>'
WHERE `icon` = 'https://idp.willy.im/icons/bender.svg';
--> statement-breakpoint
UPDATE `oauth_client` SET `icon` = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#fff" fill-rule="evenodd" d="M9 4h30v40l-5-4-5 4-5-4-5 4-5-4-5 4zM16.5 13.5a1.800 1.800 0 0 0 0 3.600h15a1.800 1.800 0 0 0 0-3.600zM16.5 21a1.800 1.800 0 0 0 0 3.600h8a1.800 1.800 0 0 0 0-3.600z"/><path d="M28 31h4" stroke="#e2682b" stroke-width="4" stroke-linecap="round"/></svg>'
WHERE `icon` = 'https://idp.willy.im/icons/invoices.svg';
--> statement-breakpoint
UPDATE `oauth_client` SET `icon` = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="90 89 860 860"><path fill="#fff" d="M210 177h155v278l236-278h187L515 502l316 360H618L365 574v288H210z"/></svg>'
WHERE `icon` = 'https://idp.willy.im/icons/kasso.svg';
--> statement-breakpoint
UPDATE `oauth_client` SET `icon` = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="5 5 14 14"><rect x="6" y="13" width="3" height="5" rx="1" fill="#fdfbfa"/><rect x="10.5" y="9.5" width="3" height="8.5" rx="1" fill="#fdfbfa"/><rect x="15" y="6" width="3" height="12" rx="1" fill="#ff8142"/></svg>'
WHERE `icon` = 'https://idp.willy.im/icons/luchy.svg';
--> statement-breakpoint
UPDATE `oauth_client` SET `icon` = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="19" fill="none" stroke="#ffe9cf" stroke-width="4.5"/><path d="M10.5 25h27a13.5 13.5 0 0 1-27 0z" fill="#ffe9cf"/></svg>'
WHERE `icon` = 'https://idp.willy.im/icons/lagom.svg';
--> statement-breakpoint
UPDATE `oauth_client` SET `metadata` = json_remove(json_set(`metadata`, '$.sites[0].logo', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#fff" fill-rule="evenodd" d="M24 3c8 10.5 14.5 17.5 14.5 26a14.5 14.5 0 0 1-29 0C9.5 20.5 16 13.5 24 3zM17.5 25.5a1.7 1.7 0 0 0 0 3.4h13a1.7 1.7 0 0 0 0-3.4zM17.5 32a1.7 1.7 0 0 0 0 3.4h8a1.7 1.7 0 0 0 0-3.4z"/></svg>'), '$.sites[0].icon')
WHERE json_extract(`metadata`, '$.sites[0].icon') = 'https://idp.willy.im/icons/ink.svg';
