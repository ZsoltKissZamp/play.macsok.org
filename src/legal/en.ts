import type { LegalSource } from './types';

const en: LegalSource = ({ op, minAge, retentionYears }) => {
  const ids = `Legal form: ${op.legalForm}. Seat: ${op.seat}. Registration no.: ${op.registration}. Tax ID (CUI): ${op.taxId}.`;
  const unregistered = 'MACSOK is currently a group of friends awaiting registration: its legal form, seat, registration number and tax ID will be added here once it is registered.';
  return {
    terms: {
      title: 'Terms of use',
      sections: [
        {
          h: '1. The operator',
          p: [
            `MACSOK Play is run by ${op.name}. ${op.registered ? ids : `${unregistered} Until then, the person responsible for the service is ${op.controller.name} (${op.controller.email}).`} Contact: ${op.email}, ${op.website}.`,
          ],
        },
        {
          h: '2. The service',
          p: [
            'MACSOK Play is a free web app to book the foosball tables at partner venues, sign up for events and tournaments, and see your own playing stats.',
            'A table can only be booked on site, with the QR code on the table; the bar approves the booking and hands out the ball. Ahead of time you can only say when you are coming.',
            ...(op.alpha
              ? ['The app is in its alpha test: for now it is mainly for the club’s friends, but anyone is welcome. Features may change and bugs may occur; if you find one, write to us.']
              : []),
          ],
        },
        {
          h: '3. Sign-up and account',
          ul: [
            `You must be at least ${minAge} years old to sign up.`,
            'One account per person. The account is personal and cannot be passed on.',
            'Use your real name: the bar identifies you by it when approving your booking.',
            'Keeping your password safe is your responsibility. If you notice unauthorised use, write to us.',
            'You can delete your account at any time on the Profile page.',
          ],
        },
        {
          h: '4. House rules',
          p: [
            'The use of the tables is governed by the house rules, which must be accepted when the account is first used. The house rules are part of these terms.',
          ],
        },
        {
          h: '5. Bookings and the ball',
          ul: [
            'A booking request expires if the bar does not approve it in time.',
            'The ball must be returned to the bar at the end of the booking. Until it is returned, the account cannot book again.',
            'If you see damage on the table, report it in the app or at the bar before you play.',
          ],
        },
        {
          h: '6. Liability for damage',
          p: [
            'The user who causes damage to the tables, the balls or the venue, wilfully or through negligence, is liable for it and must make it good. Every booking is logged under the user’s name so that damage can be traced to a booking.',
          ],
        },
        {
          h: '7. Suspension and bans',
          p: [
            'If the rules are broken, a table is damaged, a ball is not returned or others are harassed, the operator may suspend or ban the account. You can object to the decision at the contact address above; the operator answers within 30 days.',
          ],
        },
        {
          h: '8. Events and tournaments',
          ul: [
            'The names of those who sign up for an event are seen by signed-in users.',
            'In the tournaments of public events the players’ names, the matches, results and placings are visible to anyone until the end of the event, without signing in too, for example on the tournament’s page and on the screen at the venue; after the event only to signed-in users.',
            'At an event by invitation all this is seen only by the participants, those invited, the organisers and those who have the invitation link.',
            'Match results are entered by the players as the event is set up (confirmed by both sides, or one entry is enough); in a dispute the organiser decides.',
          ],
        },
        {
          h: '9. User content',
          p: [
            'A profile picture must not be offensive, misleading or unlawful, and you may only upload a picture you have the right to use. The operator may remove an unsuitable picture without notice.',
          ],
        },
        {
          h: '10. Availability',
          p: [
            'The service is free and provided “as is”. The operator aims to keep it running but is not liable for outages, maintenance or games missed because of them.',
          ],
        },
        {
          h: '11. Changes',
          p: [
            'When the terms change, the app asks you to accept the new version the next time you use it. If you do not accept it, you can delete your account.',
          ],
        },
        {
          h: '12. Governing law',
          p: [
            `These terms are governed by Romanian law. Disputes go to the competent court in ${op.court}; this does not affect the mandatory rights of consumers.`,
          ],
        },
      ],
    },
    privacy: {
      title: 'Privacy notice',
      sections: [
        {
          h: '1. The controller',
          p: [
            op.registered
              ? `Controller: ${op.name}. ${ids} For data protection matters: ${op.email}.`
              : `Controller: ${op.controller.name}, a private individual who runs the service on behalf of ${op.name} until the club is registered. ${unregistered} Contact, also for data protection matters: ${op.controller.email} or ${op.email}.`,
          ],
        },
        {
          h: '2. What data we process',
          ul: [
            'Account: name, email address, password (only as an irreversible hash), your Google sign-in ID (if you use it), profile picture (if you upload one), where you first came from (a table’s QR code, an event link, a booking code or directly; not the link itself), language and appearance.',
            'Acceptances: when the house rules and these terms were accepted, with the IP address at the time.',
            'Bookings: which table, when and for how long, extensions, handing out and returning the ball, reported damage (with the photo you attach, if any), and the bar’s decisions.',
            'Planned arrivals and queues.',
            'Visits: at which location you opened a table’s QR code or an event while signed in, and when last.',
            'Events: sign-ups, waiting list, attendance, partner, the tournament matches you played and the results you entered.',
            'If you are banned (from the whole app or from a location), the reason.',
            'Feedback: the message, the attached pictures, the page you sent it from, and your browser type and screen size.',
          ],
        },
        {
          h: '3. Purposes and legal bases',
          ul: [
            'The account, bookings, events and stats: providing the service, i.e. performing the contract with you (GDPR art. 6(1)(b)).',
            'Logging bookings and tracing damage to a booking: protecting the tables and enforcing claims, a legitimate interest (GDPR art. 6(1)(f)).',
            'The profile picture: voluntary, you can delete it at any time.',
            'Feedback: voluntary; fixing and improving the service, a legitimate interest (GDPR art. 6(1)(f)).',
            'Emails: only messages needed to run the service (confirming your email, password, event notices). No newsletters or advertising.',
            'Notifications on your device: voluntary, based on your consent (GDPR art. 6(1)(a)); you can turn them off on each device at any time.',
            'Being on the venues’ rankings: voluntary, based on your consent (GDPR art. 6(1)(a)); you can withdraw it on the Profile page at any time, and you are taken off at once.',
          ],
        },
        {
          h: '4. Who sees your data',
          ul: [
            'The bar sees your name and profile picture when approving your booking.',
            'Signed-in players see your name in planned arrivals, among event participants and in tournaments.',
            'If you play in a tournament of a public event, anyone can see your name, matches, results and placing until the end of the event, without signing in too.',
            'Your stats are seen only by you. If you ask to be on the venues’ rankings, logged-in players see your name, profile picture, and the number of your matches and wins there, at the venues that have a ranking, and the same added up over these venues on the home page.',
            'Your feedback is seen only by the operator’s admins.',
            'Venue admins and the operator’s admins see the log of their own venue; a venue admin also sees the names and profile pictures (not the email addresses) of those who have been there, so they can bar them from the venue. The operator’s admins can also view a single user’s log, across all venues.',
          ],
        },
        {
          h: '5. Processors and transfers',
          ul: [
            `Hosting and database: ${op.hosting} (Germany, EU). The data stored here stays in the European Union.`,
            `Sending email: ${op.mail}.`,
            'Google: only if you sign in with “Continue with Google”; Google’s own privacy terms then apply too.',
            'Notifications: only if you turn them on. We then store your browser’s address and keys, and the message is delivered by your browser maker’s service (Google, Apple, Mozilla or Microsoft, possibly outside the EU); its content is encrypted, they cannot read it.',
            'We do not sell data to third parties and use no advertising or tracking services.',
          ],
        },
        {
          h: '6. How long we keep it',
          ul: [
            'Account data: until the account is deleted.',
            `The log (bookings, reports with their photos, acceptances with IP address): ${retentionYears} years, then deleted automatically.`,
            `Feedback, with its pictures: at most ${retentionYears} years; deleted at once when the account is deleted.`,
            'Details of finished bookings leave the live view after 12 hours; they stay in the log for the period above.',
            'Event and tournament results are kept as part of the club’s history; when an account is deleted, its name is removed from them.',
          ],
        },
        {
          h: '7. Deleting your account',
          p: [
            `You can delete your account at any time on the Profile page. Your name, email address, password and profile picture are deleted, and your name disappears from bookings, events and tournaments. Only an anonymous ID stays in the log, for at most ${retentionYears} years, to prevent damage. An account with an open booking or an unreturned ball cannot be deleted; deleting a banned account can be requested in writing.`,
          ],
        },
        {
          h: '8. Cookies and local storage',
          p: ['We only use cookies and local storage that are strictly necessary for the service; they need no consent:'],
          ul: [
            '“play_s” cookie: keeps you signed in (180 days).',
            '“play_g” cookie: during Google sign-in, at most 10 minutes.',
            'Local storage: your chosen language, appearance, where you first opened the app from (for signing up), whose notifications this device gets, and that you closed the welcome notice and the home screen tip.',
            'Local storage, for a day at most: the page you were on when we asked you to confirm your email, to lead you back there afterwards.',
            'Local storage: a tournament you have not finished setting up, for a day at most, and a new event you have not finished, for seven days at most.',
            'No analytics, no advertising, no third-party tracking.',
          ],
        },
        {
          h: '9. Your rights',
          ul: [
            'Access: download all data stored about you on the Profile page (JSON).',
            'Rectification: change your name on the Profile page; other data is corrected on request.',
            'Erasure: on the Profile page.',
            'Portability: the downloaded JSON file is machine-readable.',
            'Objecting to processing based on legitimate interest, and restricting processing: at the address above.',
            `Complaints: to the supervisory authority (${op.authority}).`,
          ],
        },
        {
          h: '10. Security',
          p: [
            'The connection is encrypted (HTTPS), passwords are stored irreversibly, and access is limited by role.',
          ],
        },
      ],
    },
  };
};

export default en;
