# Daily Feedback App

Mobile web app (Next.js App Router + Tailwind) to pick a teacher and student
from a Google Sheet and capture multiple photos of the student's learning diary.

## Flow
1. Teacher dropdown — populated from the spreadsheet's worksheet **tab names**.
2. Student dropdown — populated from **Column C (row 3 down)** of the selected teacher's tab.
3. Take several photos with the camera, or select multiple images from the gallery.
   Each batch supports up to 20 photos for the selected student. Photos can be removed
   individually, and selecting more images appends them to the current batch.
4. Press the read button once to process the queued photos. Each image is compressed
   and sent separately, sequentially, to respect request-size limits. Progress and
   errors appear per image; a failed image does not stop the rest of the batch.
5. Review the combined date blocks, labeled with their source photo, before saving.
   Retry individual images without losing edits to other photos. A successful re-read
   replaces only that image's draft; a failed re-read preserves its previous draft.
   Unread images must be processed or removed before saving. Failed images with no
   extracted draft are excluded from the save.
6. Changing teacher or student clears all photos and drafts. Late AI responses are ignored.
7. Existing daily data is protected by default. Select the update checkbox for that date
   to change it; empty fields always preserve existing values. Repeated dates must be
   resolved before submitting. The current month uses Vietnam time.

## Setup
1. Copy `.env.local.example` to `.env.local` and fill in the Sheets credentials and Gemini key.
2. In Google Cloud: create a **Service Account**, download its JSON key, and
   **enable the Google Sheets API**.
3. **Share the spreadsheet** with the service account email as **Editor** so the app can save feedback.
4. `npm ci`
5. `npm run dev` and open the URL on your phone (same network) to test the camera.

## Env vars (.env.local)
- `GOOGLE_SERVICE_ACCOUNT_EMAIL` — the service account email.
- `GOOGLE_PRIVATE_KEY` — the `private_key` from the JSON, in quotes, keeping the `\n` sequences.
- `GOOGLE_SHEET_ID` — the ID in the sheet URL between `/d/` and `/edit`.
- `GEMINI_API_KEY` - the Google AI Studio API key used to extract diary content.

## Validation
- `npm test` runs regression tests for date parsing, protected Sheet writes,
  image size limits, multi-photo batches, partial failures, duplicate dates, student
  changes, and out-of-order asynchronous responses.
  Google Sheets, Gemini and browser APIs are mocked; these tests do not use live data.
- `npm run typecheck` checks TypeScript.
- `npm run build` checks the production build.

## Key files
- `components/FeedbackForm.tsx` — the two dropdowns + camera capture UI.
- `app/api/get-students/route.ts` — reads Column C of the teacher's tab.
- `app/api/get-teachers/route.ts` — lists worksheet tab names as teachers.
- `app/lib/googleSheet.ts` — shared Google Sheets auth helper.
