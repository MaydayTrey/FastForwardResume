# FastForwardResume helper (browser extension)

Fills the application form in front of you from your FastForwardResume
profile, for you to review, and can save the listing you are viewing. It acts
only when you press its button, on the tab in front. It never presses a
button on the page and never submits anything. See
`docs/spikes/RR-43-form-filling.md` for why it is built this way.

## Install (Chrome or Edge)

1. Open `chrome://extensions` (or `edge://extensions`) and switch on
   "Developer mode".
2. Choose "Load unpacked" and pick this folder (`apps/extension`).
3. In FastForwardResume, open Setup, find "Browser helper" and copy the
   pairing code.
4. Click the helper's icon, open "Pairing", paste the code and save.

## Use

1. Open an employer's application form in your browser.
2. Click the helper's icon and press "Fill this form".
3. Fields filled are outlined in green, and the resume chosen for the
   listing is attached. Questions it could not fill are listed in the panel:
   answer any of them there and they are placed in the form and remembered
   for next time. The rest are outlined in amber with the reason.
4. Read every field, then submit the form yourself.

## Trying it first

`test-form.html` in this folder is a made-up form for practice. To use the
helper on a file opened from disk, switch on "Allow access to file URLs" in
the helper's details on the extensions page.

## What it does not do

- Submit, or press Next or any other button on the page.
- Attach any file but your resume.
- Guess voluntary questions about you; they are filled only from an answer
  you gave. Agreements, signatures, passwords and government numbers are
  never filled or kept.
- Set drop-downs the page draws itself; those are listed as left to you.
- Overwrite a field you have already filled in.
- Contact anything but the app on this computer.

This folder is plain JavaScript, loaded by the browser as it is; the matching
of questions to your details is done by the app's core (`apply/formFill.ts`).
