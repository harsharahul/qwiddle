# Admin dashboard

Open `#/admin` on your site, for example `https://example.com/hunt/#/admin`.

## First login

There is no default password. A device asks for access, and only the site owner
can approve it.

1. Choose **Get a code**. The page shows a 12 character code.
2. Approve it:
   - **Hosted on Docklets:** ask your assistant connected to docklets.dev to
     approve the code. It sends `POST api/owner/approve` with
     `{ "code": "ABCD2345WXYZ" }` through `call_docklet`.
   - **Your own server:** run `npm run approve-admin -- ABCD-2345-WXYZ` on the machine,
     or `docker exec CONTAINER node scripts/approve-admin.mjs ABCD-2345-WXYZ`.
3. The page shows a generated password once. Save it in a password manager.

Approve only a code that is on your own screen. Approving a device replaces the
password and logs out every other device, so the same steps recover a lost one.
Sessions last 12 hours. Admin login needs `https`, or `localhost`.

## What it shows

- **Usage:** games, live hunts, reports, limits reached, storage, and games
  started each day for two weeks.
- **Hunts:** reported ones first. Read the full text, hide a hunt, restore it,
  clear its reports, or delete it. A hidden hunt cannot be opened, played or
  published, and nothing is lost if you restore it.
- **Visitors:** network addresses with country, activity and failed logins.
- **Recent activity:** the last 100 events, including every admin action.

## Locking down

| Site access | Effect |
| --- | --- |
| Open | Everything works |
| Pause new hunts | People can still play and edit existing hunts |
| Lock the site | Nobody can play, edit or create. Everything is kept |

You can also block an address for a day, a week, or until removed. IPv6 addresses
are handled as whole /64 networks. One address can be a household, a school or a
mobile network, so prefer short blocks.

**Trust** gives an address 20 times the usual limits. Use it before an event
where everyone shares one wifi network.

Admin login keeps working while the site is locked or your address is blocked.

## Personal data

Network addresses are kept for 7 days and then deleted, except in rules you add.
The site's **Privacy and safety** page says so. If you change what is stored,
update `public/about.js`. Privacy laws may give visitors rights over this data.
