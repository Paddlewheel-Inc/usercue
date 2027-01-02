# UserCue releases

## [Unreleased]

## [1.11.1]

- Email in: large or unusual emails no longer slow the server down. Very long messages are cut before they become suggestions.
- Uploads: an image a guest uploads and never uses is now removed after 24 hours, and unused guest images share a 200 MB limit. Images uploaded before this update are not touched.

## [1.11.0]

- Tasks: add tags from Settings, Tags to a task. They show in the task list and on the task board, and you can filter tasks by one.
- Tasks: when you start typing a new task, a box below lets you set its status, priority, manager, due date and tags before you add it.
- Tasks: descriptions and comments show Markdown, such as lists, links and bold text, and take images and videos. Paste or drop a file, or use the image button. Text you already have stays, and any Markdown in it now shows formatted.
- Tasks: a Timeline view next to List and Board shows each task from the day it was created to its due date.
- Bulk actions: select up to 50 suggestions in the workspace's Requests list and change their status, assignee, board or tags in one go. If some can't be changed, they stay selected and you see why.
- Follow a board: select Follow board above the list to get a notification in UserCue for each new suggestion on it. No emails are sent.
- Tags: limit a tag to certain boards in Settings, Tags. When a suggestion moves or merges into a board that doesn't use one of its tags, UserCue asks whether to keep, replace or remove it. Existing tags stay on every board until you change them.
- Comments: staff with Edit posts can lock comments on a suggestion from its More actions menu. To lock every closed suggestion, turn on Lock comments when a suggestion is closed in Settings, Community. It is off by default.
- Comments: pin one comment on a suggestion to show it above the others, for example an official answer or a workaround.
- Export: download the suggestions that match your filters as a CSV file with Export CSV, above the workspace's Requests list. It has no email addresses.
- Changelog: search updates by title and text, and show only the ones with New, Changed, Fixed or Removed notes. The search is kept in the address, so you can share it.
- Boards: change their order with the arrows next to each board in the workspace sidebar.
- Roadmap: hide it from everyone except staff by clearing Show the roadmap in Settings, General. Suggestions and their statuses stay visible on the boards.
- The browser tab no longer shows "UserCue" before your site's name when you refresh a page.
- Automod: one slow pattern no longer lets a message through without the other patterns being checked. A pattern that matches most ordinary messages is now refused.
- API: tasks have `tags`, take `tagIds`, and can be filtered with `tag`.
- API: `PUT /api/v1/boards/order` reorders boards, `PUT /api/v1/boards/:slug/follow` follows one, `POST /api/v1/posts/:id/lock` locks comments and `POST /api/v1/posts/:id/comments/:commentId/pin` pins one. Tags have `boardIds`, posts have `commentLock` and comments have `pinned`.

## [1.10.0]

- Turning off the GitHub webhook and revoking a staff invite now ask first.
- The box at the top of the feedback board now has a plus button on its right that opens the new suggestion form, so it is easier to see where to post.
- API: `GET /api/v1/comments` lists comments across all posts the key can see, with `postId`, `authorId` and `since` filters and `limit` and `offset` paging, so you no longer need one request per post. See the API guide.
- API keys can now manage more of the workspace: auto-replies, suggestion rules, automod, links, the icon library, branding, community settings, maintenance mode, the team board, and the email policy, email template, link preview card and Discord message settings. Each needs the same permission as its screen in Settings. See Settings and workspace areas in the API guide.
- Automod: check suggestions and comments before they are posted, in Settings, Rules. Add regular expressions that block a message or post it and report it to Reports, and turn on an optional default list for common English swearing, slurs and scams. Roles and API keys with the new Skip automod permission are not checked. Existing roles and keys with Dashboard get it once, and you can change that in Settings, Roles. Everything is off until you add a pattern or turn the list on.
- The SVG templates in Settings, Branding, now start from the same layout as the default cards. In the post card, a rectangle with `text-anchor` set to `middle` or `end` centres or right-aligns its text.
- Auto-replies can post under a custom name and picture instead of a team member, without creating an account. In Settings, Auto-replies, choose Custom name under Post as.
- Editor: link a published changelog update from a suggestion, comment, changelog entry or staff bio. Select Reference an update in the toolbar, next to Reference a suggestion, and search by title.
- API keys: select Regenerate on a key in Settings, API keys, or on a bot's key in Settings, Bots, to get a new secret without setting the key up again. The old one stops working straight away, and the name, permissions, expiry and allowed addresses stay the same. It asks you to confirm it's you, and you can only regenerate your own keys and those of bots you manage.
- Branding: a custom browser icon no longer flashes the UserCue icon first when you refresh a page.
- Branding: Download template under Link preview now saves the SVG in every browser. Some browsers saved a web page with an SVG name instead.
- The changelog has a Calendar view next to History. It shows each update on the day it was published, and staff also see scheduled ones. Select an update to open it.
- Tasks: UserCue can create a linked task when a suggestion becomes planned or in progress. Turn on either in Settings, General, Tasks from suggestions. Both are off by default.
- Phones: people who open the site in a phone browser see a short note on adding it to their home screen, once. Turn it off in Settings, General, Home screen app.
- Security: owners can pick five more actions that ask staff to confirm it's them, in Settings, Security: inviting staff by email, changing roles, downloading a backup, restoring a backup, and turning maintenance mode on or off. All are off by default.

## [1.9.0]

- Admin commands: locked out of your own install? Run `sudo usercue help` on the server to list accounts, print a password reset link or set a new password, turn off two-factor, sign someone out, make someone an owner, or suspend and unsuspend accounts. It works without email set up. Each change shows in the audit log as Server console. Existing installs get the command with their next update. See Admin commands in the self-hosting docs.

## [1.8.0]

- Installer: on a server that already runs nginx, Apache or another web server, choose Behind a web server I already run, or pass `--behind-proxy --domain <domain>`. UserCue then listens on the server only, and the installer offers to add the site to nginx and get a certificate with certbot. The installer now checks ports before downloading anything: it stops with the program's name when ports 80 or 443 are taken, and a fresh install moves to the next free port when 3000 is taken.
- Project management: connect Trello in Settings, Project management. Pick a board and list, create cards for suggestions by hand or automatically, and move cards to the mapped Trello list when a suggestion changes status. Use a Trello API key and API token.

## [1.7.1]

- Captchas: people who are signed in no longer solve a captcha for each suggestion, comment or report. Guests still do, and sign-in still asks when it is turned on. ALTCHA now solves itself in the background, so there is nothing to tick, and a comment box that needs sign-in no longer shows a second captcha.
- Accessibility: keyboard users can press Tab on any public page to show a Skip to content link, which jumps past the header to the page content.

## [1.7.0]

- Sign-in: connected sign-in with Discord, GitHub, Google or another provider now works when it is started on a second address, such as a custom domain on usercue.app. The provider's callback keeps using `PUBLIC_URL`, so existing redirect settings keep working. Self-hosters with a second address can set it in the new `USERCUE_SITE_URL`.
- Backups now take a consistent copy while people post. Restores check uploads before changing data, recover after an interruption and ask before replacing custom setup. Backups include import history and merge history.
- Merging suggestions keeps compatible form answers and testing responses. Review conflicts before merging, including linked project cards. Find saved differences in Merge history.
- Imports show the destination board, check CSV headings and quotes, and ask before repeating older imports with an unknown destination. Historical votes count towards totals without appearing as new activity.
- Startup and restore recount votes after removing duplicates. The staff overview finds open requests even when finished requests fill the first page.
- Weekly emails now reach eligible staff beyond the first 500. Interrupted sends resume. Someone may receive a duplicate if delivery finished just before an interruption.
- Local development starts on Node 26 with the default Vite loader.

- Health: Settings, Health now has rows for Linear and Jira issue links, with a Test button once they're connected. A row says when it uses the project management key, and a saved Jira token without the site and email shows as a problem. If the saved project management key can't be read, Fix in settings now opens Settings, Project management instead of Integrations.
- Health: Settings, Health now has a Project management row. It shows whether Linear, Jira or ClickUp is connected, and turns red when the saved credentials can't be read or the last card update failed, with the error and when it happened. Select Test to check the credentials. The test only lists your teams, projects or list, and doesn't create or change any cards. It needs the Manage settings permission, like the other tests on the page, and each person can run it 5 times a minute.
- Security: owners can pick more actions that ask staff to confirm it's them, in Settings, Security, Ask staff to confirm it's them before. The choices are deleting a post (this includes deleting a reported post and emptying a board), deleting someone's comment on a post or update, merging posts, suspending or restoring someone, and deleting a user. Staff enter their password, or a two-factor code when it's on, and a confirmation lasts 10 minutes. All are off by default. The actions that already asked, such as changing roles and deleting boards, still always ask and can't be turned off here. API keys and accounts without a password are not asked. Only an owner can change the list, changing it asks the owner to confirm it's them, and each change is in the audit log as `settings.security`. The server adds a column to `workspace` on startup, and it is included in backups.
- Warnings: staff can now warn someone before deciding whether to suspend them. In Settings, Users, open a person's actions and select Warn, or select Warn author in a post's menu to warn about that post. The person gets the warning in their Messages, marked Warning, and by email if email is set up. Warnings never suspend anyone and never expire. Settings, Users shows how many warnings each person has, and selecting the count opens their history, where a warning can be removed. Only owners and roles with the new Warn people permission can warn, see or remove warnings, and the same rules as suspending apply: no warning yourself, bots, or anyone with a permission you don't have. Warnings never show on profiles or anywhere public. Each warning and removal is in the audit log as `user.warned` and `user.warning_removed`. The server adds a `warnings` table on startup, and it is included in backups.
- Sign-in: someone whose first sign-in with GitHub, Discord, Google, Roblox, Microsoft or another provider makes a new account now sees a note at the top of the board. It explains how to delete the new account and link that sign-in to an account they already have. A sign-in that matches an existing account by email still goes straight into that account, with no note.

## [1.6.0]

- Delete account: people can now delete their own account from the bottom of the Account page. Their posts, comments and votes stay on the board, and their name on them becomes Deleted user. They're signed out everywhere and get an email saying the account was deleted, if email is set up. Accounts with a password or two-factor confirm it first, unless they signed in within the last 10 minutes. Accounts that only sign in with GitHub, Google, Discord or similar have to sign out and sign in again first. The primary owner, and the only active owner, can't delete their account until they hand over ownership. Sessions from app sign-in or the widget can't delete the account. Each deletion is in the audit log as `user.self_deleted`. The server adds a column to `sessions` on startup, so people who signed in before the update need to sign in again before they can delete an account without a password.
- Passkeys: the Account page has a new Passkeys section for accounts with a password. Add a passkey from your phone, computer or a security key, then select Sign in with a passkey on the sign-in page to skip the password and two-factor code. If two-factor is on, Use a passkey instead on the two-factor check accepts a passkey in place of the code. Adding one asks for your password or two-factor code first. Signing in doesn't count, so it asks even straight after signing in, and a confirmation lasts 10 minutes. UserCue emails the account's address whenever a passkey is added, if email is set up. This email can't be turned off or edited in Settings, like the password reset email. Changing or resetting your password removes all your passkeys. Passkey sign-in is off when the workspace only allows connected accounts, and sessions from app sign-in or the widget can't add passkeys. Passkeys use the address in `PUBLIC_URL`, or `USERCUE_DOMAIN` when that is empty. Self-hosted servers with neither set hide the passkey buttons; the installer sets `PUBLIC_URL`. On usercue.app passkeys work on your usercue.app address but not on a custom domain. Adding or removing one is in the audit log. The server adds two tables and two columns on startup. Passkeys are left out of backups, like two-factor secrets, so people add them again after a restore.
- Two-factor: signing in from your app and then entering a two-factor code now keeps the app sign-in's limits, the same as without two-factor. Before, it gave a full session.
- Co-owners: a suspended co-owner now stays on the list in Settings, Security, marked Suspended, so the primary owner can still untick them.
- Sign-in: a name changed on the account page now stays when you sign in with GitHub, Google or Discord. App sign-in still uses the name the app sends. Names changed before this release are not marked as chosen, so they are replaced at the next provider sign-in unless the person changes them again. With two-factor turned on, the provider's name and picture are only applied once the code is accepted.
- Names: a new display name now shows on everything the person wrote before, not only on what they write next. This covers renames from the account page, sign-in providers, app sign-in and bot edits.
- Comments: people who can change a post's status can move it while commenting. Pick a status next to Comment and select Comment and move. Followers get one notification for both, which opens the comment, including a move to Complete. Slack and Teams get one message, such as "Ava moved this to Planned and commented", and the suggestion's Discord message shows the new status. The API takes an optional `status` on `POST /api/v1/posts/:id/comments`, which needs the Change post status permission.
- Post forms: Settings, Post forms has a new Require a description option for each board. Posts there need some text or an image in the description. Team members and API keys skip it.
- Discord: suggestion and changelog messages now show the first image uploaded to the post or update. Each message has a Show the first image option in Settings, Notifications, Discord messages.
- Year in review: the recap now plays as a story, one highlight at a time, starting with your logo. Replay it from the card at the top of the recap page.
- Year in review: people with a recap see a card at the top of the board while it is open, with confetti the first time. The cross hides it.
- Year in review: this year's recap opens on 1 November and closes at the end of 31 December, for people who shared, voted or commented before 1 November. Earlier years can be opened at any time from the Account page.
- Bots: Settings, Bots lets owners, and roles with the new Manage bots permission, create bot accounts for tools like a Discord bot. A bot has its own name, picture, description and roles, and keys made for it on the same page. Its posts and comments show a robot icon next to its name, and Discord, Slack and Teams messages add "(bot)" after its name. Bots can't sign in and don't take a staff seat. On usercue.app the Free plan includes 1 bot and Pro has unlimited bots. Self-hosted instances have no limit. The server adds two columns to `users` on startup, and they are included in backups.
- Settings: project management has its own tab, Settings, Project management, next to Integrations. It was a section inside Integrations before. Who can open it and how it works are unchanged.
- Speed: opening a post takes 4 database round trips instead of 7, the settings page reads the workspace once instead of 10 times, and the trending sort uses a new index on votes, which took a test board with 200,000 votes from 125 ms to 1 ms. The server adds the index on startup. Guests and members no longer download changelog markdown, which only the editor uses, and an unchanged changelog feed is answered with 304 and no body.

- Speed in the browser: a vote refetches 2 fewer lists, the suggestion picker waits for a pause in typing and asks for 8 rows instead of 50, the hCaptcha and reCAPTCHA widgets load only where they are shown, which makes the main script 10 kB smaller gzipped, and avatars load as they come into view. The widget's list of recent updates is kept for a minute and cleared when an update is added, changed or deleted, so only a scheduled update can take up to a minute to show there.

- Captchas: removing a provider's saved keys asks first, and says when that turns captchas off. Choosing a provider with Use confirms with a message. If a captcha can't load, its box says so and offers Try again, and the rest of the form stays as it was.

- Email in: a message that can't be imported no longer stops UserCue reading the rest of the mailbox. It stays unread and is tried again on the next check, while later mail still comes in. A message UserCue can't read at all, such as one with an oversized header, is marked as read and skipped. Both show in the inbound activity.

- Email: a held-email summary that fails to send is retried once an hour, up to 5 times, instead of forever. The server adds two columns to `held_emails` on startup for this.

- Backups: restoring a backup keeps which Discord message belongs to each post and changelog update, and which posts already sent their shipped notices. Before, a restore led to duplicate Discord messages and repeat shipped emails.

- Discord: a slow or failed edit of a Discord message no longer posts a second copy. A new message is only posted when the old one was deleted.

- Fixes on the server: a task and its members are now saved together, so a failure can't leave a half-made task, and rate limit, name, comment, sign-in and server errors say what to do next.

- Tasks: clicking out of a task's title or description without changing it no longer saves the old text over a teammate's newer edit.

- Staff fixes: the request assignee filter lists every staff member, not only for people who can manage staff. Creating a task from a request shows the new task, or says why linking it failed. Applying suggested tags shows an error when it fails. The overview no longer says the board is empty while it loads, the reports page shows an error with Try again, and finishing setup keeps you on the setup page with an error if it fails. Deleting a task comment, a team note or a development link asks first. The date picker works from the keyboard and closes when you scroll, and dialogs return focus to the button that opened them.

- Speed: the overview loads only the requests it shows, and searching tasks, merges and request links waits for a pause in typing instead of sending a request for every key.

- Settings fixes: saving one email section no longer clears what you typed in another section on the same page. Pages that fail to load show the error instead of "No tags yet" or "Add a board first". Slack, Discord, Teams, AI assist, email in and sign-in providers confirm a save with a message. A community setting's error shows once, next to that setting. Branding image buttons wrap on phones. The users and roles lists update straight away after you remove someone from staff, and a failed image upload says what to try next.

- Feedback: your search stays in the box when you come back to the board, and it is part of the address, so you can share a search.

- Feedback widget: posting from the widget on your site keeps the widget in place and shows a link to the new post. Before, the whole UserCue site loaded inside the widget.

- Posts, profiles and changelog updates that fail to load now say so and offer Try again. Before, a dropped connection showed "not found".

- Phones: post titles use the full width, with the post's buttons on their own row. Dates in the feedback list stay on one line, and errors under the post and comment forms get their own line.

- Fixes on the public site: the sign-in page has a link back to the board, the email updates dialog can be closed while it loads or after an error, the notifications list shows an error with Try again instead of "Nothing yet" when it can't load, a failed sign-in message clears when you change a filter, All feedback on a post takes you back to that post's board, the post actions and tag menus close with Escape, and the account menu says Sign out like the rest of UserCue.

- Assignees: the assignee picker on a post now lists every teammate who can be assigned. Before, it was empty for staff without permission to manage staff.

- Speed: fewer requests on each page load. Signed-in people no longer download the sign-in pages in the background, guests no longer download the account and recap pages, and staff only download the welcome page while setting up. Only owners, who are the only people who can approve staff invites, now check the approvals count, so other staff make one request fewer on every admin page and once a minute after that.

- Captchas: Settings, Captchas now shows one provider at a time, chosen from a list, instead of all three. Saving reCAPTCHA or hCaptcha keys also switches to that provider, unless CAPTCHA_PROVIDER pins one on the server.

- Email: pick who sends your email from a list in Settings, Notifications, Email delivery. Choosing SendGrid, Mailgun, Amazon SES, Postmark, Brevo, Resend, Mailjet, SMTP2GO, Gmail or Zoho Mail fills in the SMTP host and port, and the username for providers that use a fixed one, with a note on which password to use. Only one provider sends at a time: turning one on turns the other off. A Postbound key used for receiving email stays saved.

- Settings: text that sends you to a settings page, such as "Add a tag under Settings, Tags first.", now has a "here" link straight to that page. Error messages from the server that name a settings page get the link too. People who can't open that page see the text without the link.

- Maintenance: the Message for visitors box in Settings, Workspace, Maintenance now has rounded corners like the other text boxes in Settings. Before, it was shaped like a pill.

- Updates: owners can make the server look for a new release straight away with Check now in Settings, Updates, instead of waiting for the daily check. The page shows what the server found within a minute, or says so if it couldn't reach GitHub.

## [1.5.0]

- Maintenance mode: close the site while you make changes. In Settings, Workspace, Maintenance, add an optional message and confirm. Everyone without the new Maintenance mode permission then sees a maintenance page with your logo, colours and message instead of the boards, roadmap, changelog, posts, profiles and embeds, and the API answers their requests with a 503. The sign-in page stays open, and people with the permission use the site as normal with a banner at the top. Owners get the permission automatically. Emails to your inbound address aren't turned into posts while it's on, and turning it on or off is in the audit log. Backups don't include the setting, so restoring one never turns it on.
- Co-owners: the primary owner can make other owners co-owners in Settings, Security. Only the primary owner can change a co-owner's roles, suspend or delete them, remove them from the staff, clear their bio, send them a password reset link, or stop them being a co-owner, so other owners can't remove them. Settings, Users marks them as Co-owner. A co-owner who loses the Owner role, or becomes the primary owner, stops being a co-owner. Choosing co-owners asks for a fresh two-factor code or password, and each change is in the audit log.
- Cooldowns: make people wait before they post another suggestion or comment. In Settings, Community, Cooldowns, pick a wait for each, from 10 seconds to 1 day. Anyone who posts too soon is told how long is left, and what they typed stays in the form. Guests are counted by network, so clearing cookies doesn't skip the wait. Roles with the new Skip cooldowns permission don't wait. Owners always have it, and roles and API keys with Dashboard get it when you update. Imports, email in and integrations aren't limited.
- Bios: people can add a short bio of up to 190 characters on their Account page, under their name. It shows on their public profile as plain text, and hidden and suspended profiles never show it. Staff who can manage users can clear a bio from Settings, Users or the person's profile, and each clear is in the audit log.
- Profiles: when someone has an entry on the staff page, their public profile now shows the title and bio from it. If they have no staff page bio, the bio from their Account page shows as before. The staff page itself is unchanged.
- Settings ask you to confirm before changes that could lock people out or hide things from them: turning off guest posting, hiding the changelog, turning off password sign-in or a sign-in provider, limiting who can see a board, taking a role or permission away from people, suspending or deleting an account, requiring two-factor for staff, handing over primary ownership, turning off email sending, and starting auto-archive. Turning something back on never asks, and every other setting still saves straight away.
- Browser tabs now name the page you're on, followed by your workspace name, for example "Roadmap · Acme Feedback" or "Dark mode for the whole app · Acme Feedback". This covers the board, posts, roadmap, changelog, profiles, sign-in pages, your account, and every staff and Settings page. Without a workspace name, tabs use "UserCue". Posts and profiles you can't see show "Post not found" or "Private profile" instead of their real title. Signed in, the tab also shows how many notifications you haven't read, and shared links to the roadmap, changelog and sign-in pages name the page in link previews.
- Installer: on Debian and Ubuntu, the installer can upgrade the server's packages with `apt-get update` and `apt-get upgrade` just before it starts UserCue. It's off by default: turn it on in Advanced on the summary screen, or pass `--upgrade` in a script. It never runs when you update from the menu of an existing install. It runs without questions and keeps configuration files you've changed. If Docker is upgraded, every container on the server restarts, and UserCue starts again on its own. The installer says at the end if the server needs a restart.
- Installer: the installer has a new look. It opens with a UserCue banner, joins each step to its results with a line down the left, shows how long the slower steps take, and ends with the address in a box once UserCue is running. Colours follow UserCue's pink. Terminals without UTF-8 get plain characters, and `NO_COLOR=1` still turns colour off.
- Votes: when an account has more than one vote on the same suggestion, left over from before votes were tied to accounts across devices, the extra votes are removed and the count corrected. This runs when the server starts and after a backup is restored.
- Merging: when you merge a suggestion into another, its GitHub links, Linear and Jira issue links, project management card and preview links now move to the suggestion you merge into instead of being deleted. Links the other suggestion already has are kept once, and if both have a card, the one it already had stays.
- Changelog emails: deleting a user in Settings now also removes their changelog email subscription. Before, the deleted account's address kept getting every new update.
- Pages: when the connection drops or the server restarts, a page that has already loaded now stays on screen instead of turning into an error. Before, waking a laptop could replace the whole site with "Couldn't reach the server" and lose unsaved edits. This covers the whole site, the changelog, open tasks, the staff page, messages, recaps, profiles, API keys and post forms. A page that has been deleted, or that you can no longer see, still says so.
- Errors: when a proxy in front of UserCue answers instead of the app, for example while the server restarts or when an upload is over the proxy's size limit, people now see what happened and what to do, such as "That file is larger than this server accepts. Try a smaller one." Before, they saw a raw message like "JSON Parse error: Unrecognized token '<'".
- Errors: actions that failed without saying so now show why. This covers Follow, changing a post's tags, Mark all read, logging out, deleting a task or a task update, unlinking a request from a task, removing a blocker, and turning off or creating the GitHub and Jira webhook secrets.
- Plain HTTP: on sites served without HTTPS, the embed widget works again (before, every request failed and it showed "Couldn't reach the server"), and the copy buttons for two-factor recovery codes and app sign-in code now say when the browser won't copy, instead of doing nothing.
- Embeds: when the widget signs people in from your own app, clicking a post or link opens it in a new tab again, as it does in other widgets. Since 1.4.3 it opened inside the widget, where the person was no longer signed in.
- Posts: going from one post's page straight to another, for example after merging or through a link in a comment, now opens the new post fresh. Before, the merge panel opened again on the post you merged into, and an open edit form carried over and could save the first post's title and text onto the second.
- New posts: the "Already suggested?" list under the title now looks for similar posts once you pause typing, instead of after every key. Before, a title of about 35 characters used up the limit of 30 lookups a minute, and the list stopped following what you typed.
- Phones and tablets: buttons that only appeared when you hovered, such as deleting a saved view, renaming a board, removing a task's blocker, member or linked request, deleting a task update and the task actions on the team board, now always show on touch screens, which have no hover. Computers with a mouse keep showing them on hover. Long links and words in posts, comments, post titles and changelog updates now wrap instead of widening the page, and the account menu and notification toasts no longer run off the edge of the screen.
- Light theme: the New, Changed, Fixed and Removed labels in changelog updates are readable now: their text contrast is about 5:1 instead of 1.4:1. Status colours on GitHub, Jira and Linear links and on the Health page now follow the theme you pick in UserCue instead of your device's setting, and the hCaptcha and ALTCHA checks now match it too: they were always dark.
- Settings: the Settings link in the workspace sidebar, and the Workspace and General tabs in Settings, now show a cog. Before, the icon looked like the sun on the Lights on switch.
- API: filtering the post list by an author, assignee or tag ID above 2147483647 now returns a 400 with a readable message instead of a server error.
- Loading: opening the board without a board in the address, on the site or in the embed, now asks for the post list and the status counts once instead of twice. Before, it first fetched up to 51 posts from every board, then fetched again for the first board once the board list arrived.
- Loading: the offline copy of the app that browsers save on a first visit is smaller: 20 files and 217 KB to download instead of 25 files and 364 KB. Files most visitors never use, such as the emoji list, the captcha, the embed page, staff pages, sign-in icons and the fonts for other alphabets, now load only when they're needed. Embedded widgets no longer save their own copy of the app for every site they appear on.
- Loading: the board, roadmap and post pages load less code first: the main script is 143 KB instead of 156 KB with brotli (587 KB instead of 655 KB before compression). Sign-in, account, messages, profiles, recaps, the staff page, staff onboarding and the pages reached from email links now load on their own, in the background once the page is idle.
- Live updates: tabs in the background no longer reload what's on screen each time someone posts, votes or comments. They catch up once, when you switch back to them, and the unread count in the tab title still updates while they wait. On a busy board this saves each background tab up to one reload of the post list and the open post every second.
- New posts: the "Already suggested?" lookup is faster when a title matches many posts. With 20,000 matching posts it took about 1.2 seconds instead of 4 in testing, and a title that matches a few posts still uses the search index.
- Speed: the request every page makes to learn who is signed in and how the site is set up now reads the settings once. It runs 4 database queries instead of 22 for a visitor, 5 instead of 24 for a member, and 7 instead of 29 for staff, and no longer counts every account to check whether setup is needed.
- Speed: assigning a post or task and opening the staff page settings now look up the team from the people who hold a role with dashboard access, instead of working out every account's permissions. With 20,000 accounts the lookup takes 7 ms instead of 126 ms.

## [1.4.4]

- Updates: installs made with the installer now follow stable releases, pinning the exact release image instead of `latest`. Every update downloads the new image first, takes a backup of the database, uploads, and settings, and restores it automatically if the new version doesn't start within 3 minutes. The newest 3 backups are kept. Automatic updates run at a random moment in a window you choose, 02:00 to 03:00 by default, and stay within the major version. They're on for new installs and off for existing ones until you turn them on. In Settings › Updates, owners can see the running and newest versions, press Update now and follow it on a progress bar, and change the schedule. They also see a dashboard notice when an update is available or didn't finish. Running the installer again on an existing server opens a menu to update, change automatic updates or the address, restore the newest backup, or read the recent logs. An install from the previous installer moves to the newest stable release, with a backup, the first time the installer runs again.
- Installer: run from a terminal, the installer now asks its questions with arrow-key menus: the address (a domain with HTTPS, or the server's address and port, with a live DNS check), automatic updates and their window, and a summary to install, change an answer, or open Advanced (install folder, stricter HTTPS, an older release). Each step shows a spinner and a tick, Docker's output goes to `install.log`, and a failed step shows its last lines. Scripted installs with `--yes` work as before, with new `--auto-updates`, `--update-window`, and `--update-timezone` options. New install folders with spaces or other special characters are refused before anything is written. An existing install in such a folder still runs and updates, without automatic updates.
- Changelog: signed-in readers can get new updates by email without voting. "Get updates by email" shows on the changelog page when email is set up, and they pick which types of changes to receive. Staff can change the wording under Settings, in the email templates.
- Embeds: a "What's new" bell for your own site shows how many updates a visitor hasn't read. In Settings, under Embed, choose whether the widget button shows feedback, the changelog or both, then copy the snippet. The widget panels now slide open.
- Link previews: staff can give any post its own title and image for shared links. Open the post's menu and choose Link preview.
- Link previews: design your own card for posts. In Settings, under Branding, download the SVG, edit it and upload it. Boxes named title, description, status, board, author or site are filled from each post.
- Posts: Progress now sits above the other sections and starts collapsed, showing only the latest step. Open it to see the full history.
- Visitor guide: each step on the board's guide card now has a short video of it below the text. Click a video to watch it larger.
- Online indicators: the green dot on a comment now sits on the corner of the profile picture instead of at the bottom of the comment.
- Hosted instances: a copy of the app saved in the browser that opens while the instance is restarting or updating now shows the instance's loading page instead of an error.
- Self-hosting: UserCue now gzips its pages and API responses itself when the browser asks for it. Installs made with the installer already got this from Caddy. Other setups, such as the Docker Compose file on its own, now send about a quarter of the bytes: a board's post list went from 5.1 KB to 1.3 KB.
- Loading: browsers now keep the app's script, style, font and video files for a year. Their names change with each release, so a new version still loads straight away, and repeat visits no longer download them again.
- Self-hosting: the Docker image no longer includes the tools used to build UserCue. It is 506 MB instead of 1.01 GB, and the part that changes with each release downloads as about 35 MB instead of 147 MB.
- Self-hosting: the emoji font used to draw link preview images no longer carries a second, unused copy of every emoji. The Docker image is 20 MB smaller, and the server uses about 40 MB less memory once it has drawn its first preview.
- Visitor guide: each of the three clips now loads and plays only while it is on screen, and the clips are now stored with the app's other files, so browsers can keep them between visits instead of downloading 1.4 MB of video every time.

## [1.4.3]

- Upgrading: the first start after this update builds new database indexes on votes, comments, and sessions. On a large database this can take a while, and the app isn't reachable until it finishes. If the installer stops waiting first, run it again. No new environment variables are needed.
- The API now answers a request it can't accept with `{ "error": "..." }` and a readable message, such as "Search is too long. Use at most 100 characters.", instead of the web app showing "Something went wrong". Before, the 400 response held the validator's `issues` and echoed the input back, so scripts that read `issues` should read `error` instead. Text the database can't store, such as a NUL character, is refused with a clear message and a warning in the log instead of a server error.
- The embed script now loads on other sites. It was sent with a header that told browsers to block it anywhere but this site.
- At startup, the server log warns when saved settings can't be read with the current SECRET_KEY or DATA_DIR/.secret, and names them, for example Google sign-in secret, SMTP password, or Two-factor for 3 accounts.
- Self-hosters can change the encryption key with `bun run rotate-key`. Set NEW_SECRET_KEY to the new key and run it with the current key in place. It re-encrypts every saved secret in one go, and changes nothing if any of them can't be read. Afterwards, set SECRET_KEY to the new key and restart. Unsubscribe links in emails already sent stop working.
- Settings, Health lists each connection (encryption key, outgoing email, email in, sign-in providers, GitHub, webhooks, Slack, Discord, Teams, AI assist, and captcha) as OK, Not set up, or Problem, with a short reason and a link to the page that fixes it. Email, IMAP, and webhooks have a Test button. It needs Manage settings, and the API has it at `GET /api/v1/settings/health`.
- Self-hosting and development: the Docker image and the development image pin their Bun version, and the Docker image leaves docs, tests, and local tool folders out. The development stack refreshes its packages when `bun.lock` changes and accepts GitHub Codespaces addresses and the hosts listed in `VITE_ALLOWED_HOSTS`. `bun run check` runs lint, typecheck, and tests. Lint skips files that git ignores, and `.env.example` lists `POSTGRES_PASSWORD` and `USERCUE_DOMAIN`.
- Expired sign-in sessions are deleted in the hourly cleanup. New database indexes speed up votes, sign-in, and profiles, and the voters list, the RSS feed, the settings team list, and API key requests do less work. An API key's last used time now updates at most once a minute. Server logs now name the request that failed.
- Editing with history: people can edit the title and description of their own suggestions, unless they are archived, and the text of their own comments. Staff with the Edit posts permission can edit any suggestion or comment. Edited posts and comments show "Edited" next to the time, and clicking it shows every earlier version with who wrote it and when. Anyone who can see the suggestion can see its history. Staff with Edit posts can delete an old version, for example to remove personal details, and staff edits to other people's content and deleted versions are in the audit log. Edits don't send notifications again, except to people mentioned in a comment for the first time. New `post.updated` and `comment.updated` webhook events, which existing webhooks only get once you tick them. Edit history is included in backups. The API adds `PATCH /api/v1/posts/:id/comments/:commentId`, `GET /api/v1/posts/:id/revisions`, and `DELETE /api/v1/posts/:id/revisions/:revisionId`.
- Sign in from your app: people already signed in to your own product can vote and comment without making a separate account. Turn it on in Settings, Authentication, make a signing secret, and have your server sign a short token (an HS256 JWT that lasts up to 10 minutes and works once). Send people to `/sso?token=...&next=/page`, add `data-sso-token` to the embed script, or post the token to `/api/auth/sso`. The widget signs in even when the browser blocks third-party cookies. New people get a member account. Someone whose email already has an account is asked to sign in to it once to link it, unless you turn on Trust email addresses from your app. Team accounts, owners, and suspended accounts are never signed in this way, and links, new accounts, and settings changes are in the audit log. People can see and remove the link on their account page.
- Project management: connect Linear, Jira, or ClickUp in Settings, Integrations. Choose whether cards are made for every new suggestion, when a suggestion reaches certain statuses, or only by hand from a suggestion. Map each status to a column, and a suggestion's card moves when its status changes. Suggestions show a Card row that links to their card. Credentials are stored encrypted and left out of backups, and card links are included. If a card update fails, the settings show the tool's explanation.
- Linear and Jira links: staff can link a suggestion to Linear and Jira issues by pasting the issue link or its key, like ABC-123. They appear in the Development section next to GitHub links, with the live title and status, and can be public or staff only. When a linked issue is done, staff get the same one-click Mark as shipped as a merged pull request, and the Progress timeline lists linked issues and when they were done. Connect them in Settings, Integrations with a Linear API key, or a Jira Cloud address, email, and API token, and use Test connection to check them. Optional webhooks update issues as soon as they change. If Project management already uses Linear or Jira, links reuse its credentials, and cards it creates are linked automatically. Keys are stored encrypted and left out of backups, and issue links are included.
- Discord role sync: add a Discord bot token and server ID in Settings, Integrations, then link Discord roles to UserCue roles. People who sign in with Discord, or link it from their account page, get the linked roles when they sign in and every hour. They lose them when they lose the Discord role or leave the server. Sync only adds and removes linked roles. The owner role can't be linked, and roles with dashboard access count towards staff seats. The bot token is stored encrypted and left out of backups, and role links are included.
- API keys can upload images and videos with `POST /api/v1/uploads`, so posts and changelog banners made through the API can include them.
- Private messages: team members who can manage users or delete posts can send someone a private message from the post menu (Message author) or from their profile. People read their messages at /messages, linked from the account menu with an unread count, and get a notification for each one. Messages are included in backups.
- Deleting a post opens a dialog where you can tell the author why, and the reason is sent to them as a message. The API takes it with `DELETE /api/v1/posts/:id?reason=`.
- Team board: the dashboard now has a board where anyone with dashboard access can leave notes for the team. Links in notes open in a new tab. Anyone on the team can pin up to five notes to the top. Authors can edit or delete their notes, and people who manage staff or settings can delete any note. Notes are included in backups.
- Getting started: new workspaces open with a short welcome after the owner account is created. It sets the workspace name, description, logo, and colour, who can see the board, whether guests can post, spam protection, the visitor guide, and the changelog. It then invites your team, and links to sign-in, email, and the rest of branding. Every step can be skipped, and existing workspaces don't see it.
- Visitor guide: a dismissible card on the board explains posting, voting, and following to first-time visitors. It is on for new workspaces. Turn it on or off in Settings, Community.
- Online indicators: people can turn on "Show when I'm online" on their account page to show a green dot on their picture while they use the site. It appears on their profile, with "Online now", and next to their posts and comments for five minutes after their last visit. It's off until each person turns it on, and it never shows for hidden or suspended profiles. Workspaces can turn the feature off in Settings, Community.
- A yearly recap at /recap shows signed-in people their year: suggestions shared, votes received and cast, comments, which of their ideas shipped, their most popular suggestion, their busiest month, and totals for the whole community. It is private to each person and links from the account menu in December and January and from the Account page. It is on for existing workspaces too, and staff can turn it off in Settings, Community.
- Suggestions show the version they're planned for. Link a suggestion to a changelog update that is still a draft or scheduled, and the suggestion shows "Planned for" with the update's title, plus the date when it's scheduled. Once the update is published it shows "Shipped in" as before. Anyone who can see the suggestion sees the title, so name drafts the way you'd want people to read them. The API returns it as `plannedIn` on `GET /api/v1/posts/:id`.
- In Settings, Workflow, choose which public statuses, custom ones included, get a roadmap column, and change the line under each column. You can also change the roadmap's heading and introduction there. Statuses in the planned, in progress, and complete stages stay on the roadmap until you turn off Show on the roadmap, and roadmaps with more than three columns scroll sideways.
- On the roadmap, people with the Change post status permission can drag a card to another column to change its status. It works like changing the status in the workspace, so followers, chat, webhooks, and linked project cards are told at once. Embedded roadmaps don't allow it.
- Email templates: in Settings, Notifications, change the sender name, subject, heading, message, and button of each email: status change, team reply, shipped, mention, and staff invite. Placeholders such as {post}, {status}, {actor}, and {site} fill in for each email, and a preview shows the result. Sender names can use placeholders too, so a status email can come from "Sam from Acme". Customised emails end with a small "Sent with UserCue" line unless UserCue branding is hidden. Templates are included in backups.
- Discord messages: in Settings, Notifications, change the title, description, author line, footer, and colour of the Discord embeds for suggestions and changelog updates. Choose whether to show the board, status, and vote fields or the contributors. Placeholders such as {title}, {body}, {author}, {status}, {votes}, and {site} fill in for each message, and empty lines are hidden. A preview shows the result. Customised messages are included in backups.
- Settings, Branding has a Custom CSS section for the public board, roadmap, changelog, and embeds. Admin and account pages never load it, so a mistake can't lock anyone out of settings. The public layout now has stable classes to target (`.uc-public`, `.uc-header`, `.uc-main`, `.uc-footer`, and `.uc-embed`). Only these classes and the colour variables listed in the settings are supported. Anything else, such as Tailwind utility classes, can change in any release. Custom CSS is part of the Pro plan on hosted instances and always available when self-hosting. A downgraded instance keeps its saved styles without loading them, and they can still be cleared.
- Settings, Branding has an Error pages section. Turn on a Not found page to show a heading and message for links that don't match a page, instead of sending people to the board, and change the text shown when a page fails to load. Line breaks in the messages are kept.
- Settings, Branding has a Seasonal theme: Christmas, Halloween, or Easter, or Automatic to follow the calendar (December, 15 to 31 October, and Palm Sunday to Easter Monday). It puts hats on role icons on the public pages and embeds, and drops snow, leaves, or petals on the public pages. The theme is off until you choose one, and the hats and falling effects can each be turned off. The admin area never shows it. Visitors can hide the decorations from the footer, and nothing falls for people who prefer reduced motion.
- The editor can format inline code and code blocks in suggestions, comments, and the changelog. Use the Code and Code block buttons, ⌘E (Ctrl+E on Windows and Linux), text wrapped in backticks, or three backticks followed by a space. Press Enter on an empty last line to leave a code block. Pasted Markdown and the changelog's Markdown mode turn fenced blocks into code blocks. Links inside code stay as plain text, and changelog posts to Discord and Slack show code in monospace.
- Suggestions, comments, and the changelog can quote text. Start a line with `> ` in Markdown or as you type, or use the Quote button. Press Enter on an empty last line to leave a quote.
- The editor has subtext, a smaller and quieter line for fine print such as a note under a changelog entry. Start a line with `-# ` in Markdown or as you type, or use the Subtext button.
- Once the app has settled, the dashboard, settings, tasks, reports, and changelog load in the background, so moving to one of them no longer turns the screen blank while it loads. Opening one of these pages directly can still show a brief loading screen.
- Settings forms keep what you've typed when another setting on the page saves. Before, ticking an option such as Follower alerts cleared half-typed email, webhook, and limit fields elsewhere on the page.
- A vote that doesn't save now says why, such as needing to sign in, instead of quietly undoing itself.
- Lists keep showing their results while a new search or filter loads, and searches wait for a pause in typing. A board whose filters hide every post says No matches and offers Clear filters.
- Staff see why a board or view couldn't be created, renamed, or deleted, why a settings tab couldn't load, and why an auto-reply or colour change didn't save. The digest, voting, upload, and analytics settings confirm when they save.
- Settings, Users has a search by name or email. A role that still has people can't be deleted until they're moved to another role.
- In Settings, Team, a new invite says when it is being emailed. Before, it only showed the link, even when email was set up.
- In Settings, Roles, Add icon now opens a picker with your icon library, Upload image, and Remove icon, as it does for links. Upload image adds a PNG, JPEG, or GIF to the icon library and uses it for the role. Before, Add icon opened the file browser straight away, and the uploaded image was then refused, because role icons must come from the icon library.
- Copy and Share buttons only say Copied when the copy worked, and otherwise show the link to copy by hand. After posting a comment, the comment box shows its hint again.
- Screen readers hear form errors, the vote count on vote buttons, the names of status icons and search fields, and which filter or sort is selected. Voting keeps keyboard focus on the vote button, and the Users menus close with Escape.

## [1.4.2]

- Opening a post's .json address in a browser that has visited the site before now shows the JSON, instead of the site showing Post not found.

## [1.4.1]

- Every post is also available as JSON by adding .json to its address, such as /post/12.json. It returns the same data as /api/posts/12 with the same visibility rules, so tools and AI agents can read a post without parsing the page. Post pages link to it in their HTML.
- Pages now open with the workspace colour and branding, instead of showing the UserCue ones for a moment.
- When SECRET_KEY or DATA_DIR/.secret changes, signing in with a provider now says the sign-in method needs its client secret saved again. Before, it failed with "Could not complete sign-in". The server log now names the key as the cause instead of printing a crypto error.

## [1.4.0]

- On the task board, Finished now shows or hides the Done column, and a new Cancelled button does the same for cancelled tasks.
- Roles have four new permissions under Posts: View development, View previews, View tasks on posts, and View team notes. They control what staff see on a suggestion, and View team notes also covers AI assist. Roles and API keys with Dashboard get all four, so nothing changes until you turn one off in Settings.
- On a suggestion, staff see Development, Try it, Tasks, and Team notes collapsed. Select a heading to open it.
- Settings are grouped into Workspace, Boards, Connections, People, Security, and Data, with the pages of each group in a second row. Page addresses stay the same.
- Slack, Discord, and Teams can post changelog updates. In Settings, Notifications, under Slack, Discord, or Teams, send them to the same webhook as suggestions or to a separate one. Both options are off until you turn them on. Editing an update also edits its Discord message.
- Owners can download a template for the link preview image in Settings, Branding, edit it, and upload it as PNG or JPEG.
- When owner approval is on, every active owner gets an in-app notification and an email when a staff change waits for approval, with a link to Settings, Security. Owners see the number of waiting requests on the Settings link and the Security tab. The email can be turned off under Settings, Notifications.
- The Reports page and its count in the sidebar update as soon as someone reports or resolves something, for staff only. When live updates are off they still check every minute.
- The API can list, count, and resolve open reports, and create new ones, with the same permissions as the Reports page. Suspending an author from a report now happens in one step and follows the same owner protection as Settings, Users.
- Staff can add preview links, like a staging site or a beta build, to a suggestion and show them to followers and voters or to everyone. Invite to test notifies followers and voters in the app and by email, asking them to try it and say whether it solves their problem. Each suggestion also has a Progress timeline that lists its status changes, linked GitHub work, previews, and when it shipped.
- Boards can be hidden in Settings, Board access. A board can be open to everyone, to signed-in members, or to chosen roles. Staff always see every board. Existing boards stay public.
- Staff who can edit posts can make a post staff only or limit it to chosen roles, from the post or when they create it. Hidden posts show a lock and stay out of lists, counts, search, the roadmap, the changelog, profiles, link previews, and notifications for everyone else.
- Workflow statuses can be private. A post keeps its public status and can carry one private status, such as Investigating, that only staff see and can filter by.
- Owners can restore backups of up to 2 GB, including uploads. The file is saved to disk while it loads instead of held in memory, and the limit can be changed with RESTORE_MAX_MB. Other requests keep their normal size limit. Backup downloads with uploads now stream instead of being built in memory first.
- After a restore, Settings, Backups shows how many people need to set a password, since passwords are never in backups. Owners can email each of them a one-time link, within the email limits, or download the links when email is not set up. Backups now keep connected sign-in links, so people who sign in with a provider are not affected.
- Merging two suggestions that both got the same auto-reply now keeps one copy of the reply. Replies people wrote under the removed copy move to the one that stays.
- Each auto-reply has an Also reply to imported posts option, off by default. When it is on, posts brought in by an import that carry the reply's tag get the reply too.
- Imports can fill in board fields. In Settings, Integrations, under Import feedback, pick a board, match its fields to columns, and the answers are saved on the imported posts after a check against each field type. Rows without a board go to the picked board.
- On boards shown as a form, answers already written into the post title or text are no longer repeated in the answers block below it.
- Board fields can be marked Only staff can see answers in Settings, Post forms. Those answers are shown to staff and to the signed-in person who posted, and are hidden from everyone else on the post, in the API, and in the embed. Form titles and text leave them out. Staff-configured webhooks still include them.
- Pro and self-hosted workspaces can hide the UserCue branding in Settings, Branding. The footer drops the UserCue and Paddlewheel links, the header uses the workspace name, and invite emails name the workspace. The option turns itself off if the plan no longer includes it.
- Owners can upload a square PNG as the app icon in Settings, Branding. It is used when people install the site or add it to a home screen, scaled to each size the device needs. The install name now follows the workspace name.
- Staff can upload their own small PNG, JPEG, or GIF icons in Settings, Icons, and pick them for workflow statuses, boards, and roles. Boards can also use a built-in icon, shown in the board tabs and the workspace sidebar. Deleting an icon puts anything using it back on its default.
- Add shortcut links in Settings, Links. Public links appear in the site navigation, and staff links appear only in the workspace sidebar. Each link can have an icon, and visitors confirm before leaving for another site.
- Boards can ask for extra fields on new posts: short text, long text, number, single select, checkbox, or link. Answers show in a block on the post, in the API, and in webhooks, and staff can search them.
- Boards can start new posts from a template, such as headings for steps to reproduce. People can change it before posting.
- A board can show as a form that lists its fields as questions and builds the post title and text from the answers.
- Boards can set the shortest and longest title and description, and mark fields as required. The form shows what is missing before anyone posts, and the server checks it too. Posting rules can now apply to a single board.
- Unsent posts and comments are saved in the browser and come back when you return, with an option to discard them.
- Owners can download a full backup of the workspace from Settings, Backups, with or without uploaded files, and restore it into an empty workspace or, after confirming, over an existing one. Passwords, sessions, API keys, and integration secrets are never included.
- Staff can link suggestions to GitHub issues, pull requests, and releases. Links can be public or staff only, show the live title and state, and a merged pull request or published release offers a one-click Mark as shipped. After shipping, voters and followers can say whether it solved their problem, and staff see the answers apart from the status. An optional token and webhook are in Settings, Integrations.
- API keys can be limited to a list of IP addresses or CIDR ranges, IPv4 or IPv6. Requests from other addresses are refused.
- Owners can turn on owner approval for staff changes in Settings, Security. Staff invitations and roles with dashboard access from someone who isn't an owner then wait until an owner approves or rejects them.
- Accounts with a password can turn on two-factor sign-in with an authenticator app in Account, by scanning a QR code or typing the setup key, and get one-time recovery codes. Owners can require two-factor for staff in Settings, Security. Changing someone's roles, deleting a board, handing over primary ownership, and approving requests ask for a fresh code, or the password when two-factor is off.
- Forgot password on the sign-in page emails a reset link that works once, for one hour. Resetting a password signs out every device. When email is off, anyone who can manage users can create a one-time reset link from Settings, Users. Owners can require staff to ask an owner for a reset in Settings, Security.
- The account that set up the workspace is now its primary owner. Other owners can no longer change the primary owner's roles, suspend them, or delete them. The primary owner can hand the role to another owner in Settings, Security.
- Roles have separate Change post status and Delete posts permissions, so a role can update statuses without being able to delete. Roles that could manage posts keep every ability they had. The role editor groups permissions by area.
- The editor offers to turn a pasted or typed web address into a link. Plain web addresses in suggestions and comments now show as links, with the usual notice before leaving the site.
- Everyone can sort a board by trending and filter it by any status, tag, author, date, or minimum votes. Filters stay in the address, so a filtered board can be shared.
- Names on suggestions and comments open a public profile with that person’s suggestions, comments, roles, and a few stats. People can hide their profile in Account, which leaves only their name. Email addresses are never shown.
- Staff can pin up to five suggestions to the top of a board. Boards can show posting guidelines, written in Markdown, above the new suggestion form.
- Workspaces can archive suggestions a set number of days after they are completed or closed. Archived suggestions leave the boards and roadmap, keep working links, and stay available to staff under Archived. Staff can also archive and restore a suggestion by hand. This is off by default.
- Anyone who can comment can report a suggestion or comment. Staff who manage posts review open reports in the dashboard and can dismiss them. Deleting the content also needs Delete posts, and suspending the author needs Manage users. Moderators can also get an in-app notification for new reports.
- Email in can read an IMAP mailbox instead of using Postbound. Add the server, login, and folder under Settings, Integrations. UserCue checks for unread mail on a schedule, turns each message into a request, and marks it as read.
- Email in can be limited to a list of accepted addresses under Settings, Integrations. Mail sent to other addresses is ignored. An empty list keeps accepting every address.
- Workspaces can set a maximum number of emails per hour and per day under Settings, Notifications, Email limits. Above the limit, updates are held and each person gets one summary email later instead of losing them. There is no limit by default.
- Under Settings, Notifications, Email types, workspace admins can turn each kind of outgoing email on or off: status changes, shipped notices, team replies, mentions, the weekly digest, and staff invites. Everything stays on by default.
- Staff with the Manage settings permission can set up auto-replies under Settings, Auto-replies. When a suggestion gets the chosen tag, on creation or later, the reply is posted once as a comment from the chosen team member.
- Signed-in people can follow or unfollow a suggestion without voting. Authors, voters, and commenters follow automatically. Followers hear about status changes, team replies, and shipped work in the app and by email, and get one notice per change even if they also voted.
- Post addresses with the id written another way, such as +12 or 12.0, return Not found. Before, they skipped the check that hides private posts and boards.
- Adding, changing, or removing GitHub links needs View development, and changing previews or sending test invites needs View previews, as well as Edit posts. The Progress timeline follows the same permissions, and private statuses and the posting rules of hidden boards are no longer shown to people who can't see them.
- Reports need Dashboard as well as Edit posts, and reports on comments stay open when their suggestion is merged.
- Turning on two-factor, creating or changing an API key, removing someone from staff, and adding an existing account to staff ask for a fresh code first.
- While staff must use two-factor, an owner who hasn't set it up can't use owner-only actions. When staff must ask an owner for a password reset, only owners can create reset links for staff. Letting a sign-in provider create team accounts needs the same rights as inviting staff.
- Changing the email server, username, or AI base URL clears the saved password or key unless a new one is entered. SMTP sign-in now requires STARTTLS for servers that aren't on the same machine.
- Sign-in takes the same time whether or not an account exists. Forgot password checks the captcha before counting the request.
- Google Analytics never measures invite, password reset, or unsubscribe pages. Only the feedback, roadmap, and changelog embeds can be shown inside another site. Signing out clears unsent posts and comments saved in the browser.
- Wiping a board needs Delete posts. Role icons must come from the icon library.
- Search ignores upper and lower case. Links with & in them stay intact after editing. Quotes and apostrophes in emails, excerpts, and webhooks no longer show as `&quot;` or `&#39;`, and entities people type, such as `&lt;`, show as typed.
- After a restore, password sign-in stays on when no sign-in provider is set up. Password link downloads can't run spreadsheet formulas.
- The server starts after a built-in role is renamed and a new role takes its old name. Held email summaries and Discord changelog posts no longer hold up other deliveries when one fails or is slow.
- Removing your vote no longer unfollows a suggestion you commented on. Commenting on a task with a status change keeps edits other people made at the same time.
- Staff with View tasks or View team notes see those sections on a suggestion even without permission to edit it.

## [1.3.9]

- Links in sign-in, invitation, and webhook messages now use the address staff use, not the address a request claims. Requests from other sites can no longer change data while someone is signed in.
- Staff can no longer give a role, an invitation, or another person permissions they do not hold themselves.
- Deleting comments and editing the changelog now need the Manage posts permission.
- Guests can no longer vote while guest feedback is turned off, suspended accounts cannot vote, and anonymous votes are limited per network address.
- Live updates no longer tell visitors when staff are active. Tasks and staff notes are only sent to staff, and live connections from other sites are refused.
- Public names never show an email address. Google accounts without a display name use the part of the address before the @ sign.
- The HTTPS installer gives Caddy a fixed address and trusts only that address as a reverse proxy.
- Database connections can require a verified hybrid TLS handshake with `DATABASE_TLS_KEY_EXCHANGE=hybrid-only`. In Docker Compose, `USERCUE_DATABASE_URL` selects an external PostgreSQL server.
- Set `INTEGRATION_TLS_KEY_EXCHANGE=hybrid-only` to require hybrid key exchange for server-side integrations and SMTP. Plain HTTP and incompatible providers are declined in this mode.
- The HTTPS installer accepts `--tls-key-exchange hybrid-only` for workspaces that require post-quantum key agreement. The default still accepts older clients.
- Servers sharing a new data directory now pick up the same encryption key on first start. Existing encrypted settings still open with the original key.
- Only workspace owners can suspend, demote, or delete another owner. Concurrent account changes keep at least one active owner.
- Upgrades reuse the workspace address for connected sign-in and staff invitations. The installer can restore a missing `PUBLIC_URL` from its Caddy hostname. Manual deployments can use `PUBLIC_URL` or an existing `USERCUE_DOMAIN`.
- Feedback received by email shows the sender’s name without attaching the message or its vote to a registered account.
- Anonymous request limits now also use the client’s network address. Set `TRUSTED_PROXY_IPS` when UserCue sits behind a reverse proxy you control.
- Scoped and expiring API keys can no longer create, extend, or revoke credentials. Staff can still manage their keys in Settings.
- Changing a password signs out other devices. Suspending an account ends its sessions. The database now stores hashes of session tokens, including sessions carried over during an upgrade.
- Workspace setup now creates a single owner when two setup requests arrive together. Accepting an invitation and creating its account also commit together.
- Connected sign-in matches existing accounts only through a linked provider ID or a verified address the provider can vouch for. Microsoft and Roblox accounts can be linked from Account after signing in.
- Update the HTTP server, mail sender, and build dependencies to patched versions. SMTP messages use only the content supplied by UserCue.
- Uploaded media now uses the same sandbox policy on both public URLs. Workspaces with guest posting turned off require sign-in for image uploads.
- The installer now runs the requested release tag or builds the selected branch. Upgrades remember the ref and keep custom image overrides.
- The HTTPS installer publishes Caddy on ports 80 and 443 and checks the certificate and reverse proxy before reporting that the site is ready.
- Public pages download less JavaScript. The browser loads staff screens when a team member opens them.
- Shipped suggestions notify all registered voters. Email and changelog webhook deliveries survive restarts and retry temporary failures. Each webhook retry carries the original event ID. Disabling a webhook or removing its changelog subscription cancels the deliveries still queued for it.
- An SMTP send now stops after 60 seconds if the mail server has not accepted the message. Shipped notices that time out are retried.
- Search and filter the full task list by title, parent title, or priority. Load more tasks in list and board views. Counts include every matching task. Adding a blocker searches every open task by title and lists an exact match first.
- Load more suggestions on feedback boards, in staff requests, and in each roadmap lane. Roadmap counts include the whole lane.
- Retry a CSV or JSON import with the same file and column mapping after a connection drops. Rows already imported, including rows without a date, are skipped.
- Imports now treat “Unresolved”, “Incomplete”, “Not started”, and negated completion labels such as “Not shipped” as open when the workspace has no matching status.
- Enforce the active vote limit across simultaneous requests. People who have used their last vote can still suggest an idea. Their suggestion starts without an automatic vote.
- Two people can now edit different fields on the same task without overwriting each other’s work.
- Merging suggestions keeps their linked tasks, including tasks already linked to both suggestions.
- Keep guest posts and comments under their original names when the server restarts. Existing account links are preserved.

## [1.3.8]

- Fix a security issue where a crafted link in a suggestion or comment could run script in the viewer's browser. Update as soon as you can.

## [1.3.7]

- Show new suggestions, comments, votes, reactions, and other changes in real time, without reloading. This uses a WebSocket at `/api/live`. A reverse proxy in front of UserCue has to allow WebSocket upgrades on that path, or you can turn it off with `LIVE_UPDATES=false`.
- Highlight the editor's toolbar buttons to show the formatting at the cursor or on the selected text. Pressing Highlight again now removes it.
- Fix a signed-in person being able to upvote the same suggestion again from another device. Votes cast as a guest are now linked to the account on sign in. Duplicate votes saved before this stay until the person removes their vote.
- Ask for confirmation before following a link to another site. The dialog shows the full address.
- Add custom upload limits under Settings → General, with one for images and one for videos. Each accepts up to 100 MB, and 0 allows the full 100 MB. While this is off, the limits stay at 1.5 MB for images and 32 MB for videos. If a reverse proxy sits in front of UserCue, its own body size limit still applies.
- Add a public staff page. Under Settings → Staff page, list team members with a title, bio, and photo, arrange them into groups, and choose their order. Each person has a profile, and can edit their own bio there with the same editor and markdown as suggestions. The page is off until you turn it on, and editing it needs the new Staff page permission, which owners get automatically. It is also available in the API under `/api/v1/staff-page`.

## [1.3.6]

- Require a setup key before the owner account can be created on workspaces hosted on usercue.app. The key is shown on the instance page in the usercue.app dashboard. Self-hosted installs are unchanged.

## [1.3.5]

- Add strikethrough formatting to the editor, with a toolbar button, the `⌘⇧X` shortcut, and `~~text~~` in Markdown and while typing.
- Open the new suggestion right after it is posted instead of staying on the feedback list.
- Add ALTCHA as a third captcha provider. It is built in and needs no keys: the browser solves a small proof-of-work challenge served by UserCue and the server verifies it, so nothing goes to a third party and no cookies are set. Choose it under Settings → Captchas or with `CAPTCHA_PROVIDER=altcha`. It is used automatically when no reCAPTCHA or hCaptcha keys are set, so captcha actions can now be turned on without any setup.
- Add multiple linked suggestions on changelog updates, up to 10 per update. Link or remove each one from the editor, every linked suggestion shows on the update, and the AI draft uses all of them. The API accepts `postIds` and returns `linkedPosts`, and the `changelog.published` webhook now includes `postIds`.
- Add API key expiration. Choose 7 days, 30 days, 90 days, a year, or never when creating a key, and change it later from Edit. Expired keys stop working with an `API key expired` error, and the list marks keys that are expired or expiring soon.

## [1.3.4]

- Count staff seats from role permissions correctly.

## [1.3.3]

- Add captcha key entry under Settings → Captchas so hosted workspaces no longer need environment variables. Site and secret keys for reCAPTCHA and hCaptcha can be saved there, the secret is encrypted and hashed and never shown again, and saved keys take priority over the environment. Admins can choose the provider when both are set up, or remove saved keys to fall back to the environment.

## [1.3.2]

- Add configurable reCAPTCHA v2 protection for new posts, comments and replies, sign-in, and workspace setup or invites. Keys are read from `RECAPTCHA_SITE_KEY` and `RECAPTCHA_SECRET_KEY`; admins enable each action under Settings → Captchas, and `RECAPTCHA_ACTIONS` can force actions on from the environment. Tokens are verified on the server before an action goes through.
- Add hCaptcha as an alternative to reCAPTCHA. Set `HCAPTCHA_SITE_KEY` and `HCAPTCHA_SECRET_KEY`, and use `CAPTCHA_PROVIDER` to choose one when both are configured. `CAPTCHA_ACTIONS` replaces `RECAPTCHA_ACTIONS`, which still works. The captcha now sits in its own fixed-size section of the post form.
- Add suggestion rules. Owners write rules people must agree to before posting, either for every suggestion or only when a particular tag is chosen. Manage them under Settings → Rules. Team members and API keys skip them, and the server rejects a post that is missing an agreement.
- Add multiple roles per person. Permissions from every role combine, and several role icons stack together the way overlapping profile pictures do.
- Add one-click unsubscribe links to email footers for updates and the weekly digest, with `List-Unsubscribe` headers on SMTP. People can resubscribe from the same page.
- Add a Google Analytics 4 integration under Settings → Analytics. The script only loads after a visitor accepts the cookie banner, and team members, the admin area, and embedded widgets are not tracked.
- Add a cookie banner that lists the cookies in use, asks visitors to accept or decline when Google Analytics is on, and can be reopened from the footer's Cookie settings link.
- Redesign the sign-in and setup pages with a borderless layout, field icons, and a show or hide password toggle.
- Rework the Tasks area, the request detail page, the requests filters, API keys, and the audit log, which now shows each person's profile picture. API key lists show every workspace key, and no part of a key is shown after it is created.
- Group settings tabs with icons and even spacing.
- Fix a duplicate account being created at startup for a connected login that was already linked to a user.
- Fix the select focus glow staying on after a click, the gap on role chips without an icon, and the uneven cut on overlapping avatars.

## [1.3.1]

- Fix fresh database startup by creating the posts author index after the `author_id` migration.

## [1.3.0]

- Send email and receive feedback by email through Postbound instead of Resend. Existing settings carry over, but replace an old key with a Postbound `pb_…` key and point webhooks at `/api/inbound/postbound`. Environment variables are now `POSTBOUND_API_KEY` and `POSTBOUND_FROM`.
- Add a Send test email button under Settings → Notifications. It sends to your account address through the enabled provider and shows the last result.

## [1.2.4]

- Add staff-only tasks for planning work next to your feedback. Give a task a status, priority, due date, and health (on track, at risk, or delayed), then name one manager and any number of members.
- Show tasks under Work in the sidebar, with Mine, Everyone, and Unowned views, quick add, and a My tasks count. Overview lists your open tasks.
- Mark a task as blocked and record why and which tasks it is waiting on. Blockers clear when the task leaves Blocked, and people waiting on a task are notified when it is done. Circular blockers are rejected.
- Link tasks to feedback requests so the work stays connected to what people asked for.
- Leave comments on a task. A comment can also change the task's status or health in the same step, and status changes, blockers, and member changes appear in the activity timeline. Long runs of updates collapse so the timeline stays short.
- Notify people in the bell when they are added to a task, made its manager, commented on, or when a blocker they were waiting on finishes.
- Add a Manage tasks permission for deleting tasks and comments that other people wrote. Existing roles that can manage posts get it automatically.
- Add task endpoints to the public API, documented in `docs/api.md`.
- Redesign dropdown menus across the app. They are borderless, thinner, and highlight one row at a time. The workflow Stage field now uses the same dropdown as everything else.
- Add a themed calendar date picker and auto-growing text fields.

## [1.2.3]

- Add video support to media, drag-and-drop media support

## [1.2.2-rc.2]
- Add video support to media, drag-and-drop media support

## [1.2.2]
- Add video support to media, drag-and-drop media support

## [1.2.1]

- Add board wipe, redesign the admin overview, and dock the sidebar.
- Showing '?' instead of '.

## [1.2.0]

- Suggest similar posts while someone writes a new one, and let staff merge duplicates. Votes and comments move to the kept post, and the old link redirects.
- Add impact and effort scoring, internal notes, and priority sorting for staff. Triage tools can be turned off in settings or limited to certain boards.
- Filter requests by tag, assignee, and minimum votes, and save views from the staff workspace.
- Notify voters when a request ships, show a shipped badge on posts, and link changelog entries to the posts they close.
- Add a weekly email digest for staff, with per-user opt out, plus email preferences on the account page.
- Add Slack notifications, signed webhooks, and an audit log.
- Accept feedback by email through Resend inbound webhooks.
- Add an embeddable feedback widget and inline board, roadmap, and changelog embeds.
- Import posts from Canny, Featurebase, Productboard, or CSV.
- Add optional AI assist with any OpenAI-compatible provider for thread summaries, tag suggestions, and changelog drafts.
- Add a per-person vote limit.
- Write changelog entries in markdown. Headings such as `## New` and `## Fixed`, or `[Removed]` tags, become section chips.
- Group settings under clearer tabs: Notifications, Integrations, and Team.
- Document the public API, webhook signatures, and Zapier and Make recipes in `docs/api.md`.

## [1.1.0]

- Add instance plan limits on staff seats. When `USERCUE_PLAN_FILE` points to a plan file, staff accounts and pending invites are capped by the plan. An invalid or unreadable plan file falls back to the free plan. If the variable is unset, nothing is limited.
- Show staff seat usage and a plan-limit notice in Settings.
- Register the PWA service worker in dev only when `PWA_DEV=true`.

## [1.0.3]

- Implemented app version label to Dockerfile for better version tracking on hosted versions of UserCue

## [1.0.2]

- Publish native AMD64 and ARM64 Docker images under matching release tags.

## [1.0.1]

- Fix database initialisation on fresh installations and preserve existing API key permissions during upgrades.

## [1.0.0]

- Initial versioned release.
- Automated Docker image publishing through GitHub Actions.
- Application version information at `GET /api/version`.
