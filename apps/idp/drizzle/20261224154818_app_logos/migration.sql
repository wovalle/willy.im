-- Each app's logo moves into its registration, as the SVG itself.
UPDATE `oauth_client` SET `icon` = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <circle cx="32" cy="5" r="3" fill="#A9BCC6" stroke="#15181C" stroke-width="2" stroke-linejoin="round"/>
    <path d="M30.6 8.5H33.4L34.6 15H29.4Z" fill="#A9BCC6" stroke="#15181C" stroke-width="2" stroke-linejoin="round"/>
    <path d="M26 18.5Q32 12.5 38 18.5Z" fill="#A9BCC6" stroke="#15181C" stroke-width="2" stroke-linejoin="round"/>
    <path d="M18 63V31C18 22.5 24 17.5 32 17.5S46 22.5 46 31V63" fill="#A9BCC6" stroke="#15181C" stroke-width="2" stroke-linejoin="round"/>
    <path d="M19.5 26H44.5A8.5 8.5 0 0 1 53 34.5V34.5A8.5 8.5 0 0 1 44.5 43H19.5A8.5 8.5 0 0 1 11 34.5V34.5A8.5 8.5 0 0 1 19.5 26Z" fill="#A9BCC6" stroke="#15181C" stroke-width="2" stroke-linejoin="round"/>
    <path d="M20 28.5H44A6 6 0 0 1 50 34.5V34.5A6 6 0 0 1 44 40.5H20A6 6 0 0 1 14 34.5V34.5A6 6 0 0 1 20 28.5Z" fill="#15181C"/>
    <path fill="#F3EDB0" d="M21.75 30H26.25A4.75 4.75 0 0 1 31 34.75V34.75A4.75 4.75 0 0 1 26.25 39.5H21.75A4.75 4.75 0 0 1 17 34.75V34.75A4.75 4.75 0 0 1 21.75 30ZM37.75 30H42.25A4.75 4.75 0 0 1 47 34.75V34.75A4.75 4.75 0 0 1 42.25 39.5H37.75A4.75 4.75 0 0 1 33 34.75V34.75A4.75 4.75 0 0 1 37.75 30Z"/>
    <rect fill="#15181C" x="19" y="32.5" width="4.5" height="4.5"/><rect fill="#15181C" x="35" y="32.5" width="4.5" height="4.5"/>
    <path d="M23 46H41A3 3 0 0 1 44 49V55A3 3 0 0 1 41 58H23A3 3 0 0 1 20 55V49A3 3 0 0 1 23 46Z" fill="#F3EDB0" stroke="#15181C" stroke-width="2" stroke-linejoin="round"/>
    <path d="M20 52H44M26 46V58M32 46V58M38 46V58" stroke="#15181C" stroke-width="1.5"/></svg>'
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
