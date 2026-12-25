# Privacy policy — draft (requires legal review before publication)

Last updated: December 13, 2026 (wording approved by the founder on 2026-12-13). **Superseded:** the page
to publish is `apps/promptly/privacy/index.html`, which was extended on 2026-12-25 and awaits approval;
the changes are listed in `legal-updates-2026-12-08.md` §6. See also `privacy-consistency-2026-12-10.md`.

**Summary:** Promptly works without an account. Scripts, recordings, captions and settings are stored
on your device, and in your phone's backups if you have them turned on. We do not upload your videos.

1. **Data stored on your device:** scripts and their versions, recordings, captions, settings, usage
   counters (e.g. free Voice Follow takes). They are stored only on this device, and in your phone's
   backups if you have them turned on (iCloud Backup or a computer backup on iPhone; Android backup or
   device transfer, which Android turns on by default). Backups are kept by Apple, Google or on your
   computer under your backup settings; you can turn them off in the phone's settings.
   **Delete all** (Settings › Privacy & data) removes your scripts, recordings, captions and settings. It
   keeps two things: the free Voice Follow trial counter, so the free trial cannot be restarted by deleting
   data, and the anonymous purchase ID used by RevenueCat, so purchases keep working and can be restored.
   Videos saved to Photos or shared outside the app, and existing phone backups, are not affected.
2. **Camera and microphone:** used only while you record. Recordings are saved on your device and are
   shared only when you export or share them.
3. **Speech recognition:** Voice Follow and captions use the speech recognition built into the phone (Apple
   Speech on iOS, Android speech recognition on Android). Captions are made only with on-device
   recognition: if your language has no on-device model, Promptly says so instead of sending the audio.
   Voice Follow asks for on-device recognition where available (on iOS it always asks, and the system
   uses it when the language has an on-device model). When the system recognizer works online instead,
   Apple or Google process the audio on their servers under their own privacy policies. To help
   recognition, Voice Follow also gives the recognizer up to 100 distinctive words from your script; these
   words reach Apple or Google only when recognition runs online.
4. **AI Script Studio (optional, only if and when AI features are available in your version; asks for
   consent first):** the launch version has no AI features and sends nothing to our server or to Anthropic.
   When AI is available and you tap an AI action, Promptly sends your script or the text you entered (the
   editing tools send the whole saved script), together with the anonymous purchase ID (item 5) and a
   device-integrity check (Apple App Attest on iOS, Google Play Integrity on Android), to our server,
   hosted on Cloudflare. Our server uses the device check to confirm the request comes from a genuine copy
   of Promptly, checks your plan with RevenueCat, and forwards the text to our AI provider, Anthropic
   (Claude), to generate a draft. Our server does not store your script or text. Anthropic does not train
   on it. It keeps it for at most 30 days (usually not at all once the draft is returned), longer only if
   its safety systems flag the request or the law requires it.
   To apply fair-use limits and protect the service, our server keeps (none of it contains your text):
   - daily request counters per IP address, deleted after midnight UTC at the end of that day;
   - monthly and lifetime AI request counters linked to the anonymous purchase ID, kept while you use the
     app and deleted on request;
   - device attestation keys used for the device check, kept for 400 days.
5. **Purchases:** handled by Apple / Google; RevenueCat processes purchase records and a randomly
   generated, anonymous purchase ID to manage your subscription. You can see and copy this ID in
   Settings › Privacy & data. We do not receive your payment details.
6. **Analytics:** off by default. If you turn it on in Settings, [provider TBD] receives anonymous usage
   events (e.g. "recording completed") without content or personal data. (No provider is wired in the
   launch build.)
7. **Deleting data we hold:** to have server data deleted, e-mail support with the anonymous purchase ID
   shown in Settings › Privacy & data. We delete it within 30 days. If AI features have never been
   available in your version, our server holds no data about you. You can also ask us about the purchase
   data RevenueCat holds for that ID.
8. **Children:** not directed to children under 13.
9. **Contact:** the support e-mail address shown on the website; in the app, Settings › Help › Contact
   support opens an e-mail to it.
