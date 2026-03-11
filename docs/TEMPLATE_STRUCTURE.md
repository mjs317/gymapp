# Google Sheet Template Structure

This document defines the exact structure your Google Sheet must follow for the Gym App to read and write data correctly. **Do not name any routine tab "Log", "Additions", or "Completion"** — those are reserved sheet names.

---

## Workbook layout

- **Routine tabs**: One tab per routine (e.g. "PPL", "5/3/1", "Week A"). Each tab contains the **Plan** table for that routine.
- **Reserved sheets** (create these as separate sheets in the workbook):
  - **Log** — all set-by-set and metcon logs
  - **Additions** — ad-hoc exercises added to a day (keyed by Routine + Day only)
  - **Completion** — day complete + session notes (Routine, Week, Day, Date, Notes)

---

## 1. Plan (per routine tab)

Each routine tab has a table starting in row 1. **Row 1 is the header row.** Data starts in row 2.

| Column           | Required | Meaning |
| ---------------- | -------- | ------- |
| Week             | Yes      | Week index: 1, 2, 3, … Rows with the same Week and Day form one workout day. |
| Day              | Yes      | Day index: 1, 2, 3, … or label (e.g. "Push", "Pull"). |
| Day Title        | No       | Display name for the day (e.g. "Push Day"). |
| Type             | Yes      | `strength`, `metcon`, or `circuit`. Drives UI and logging. |
| Exercise         | Yes      | Exercise or metcon name. |
| Target Sets      | Yes      | Number of sets (e.g. 3, 4). |
| Target Reps      | Yes      | Reps per set or "MAX", "AMRAP", etc. |
| Target Weight    | No       | Suggested weight in lbs. Used to pre-fill inputs (greyed). |
| Rest (sec)       | No       | Rest in seconds for that set. If present, overrides app-derived rest. |
| Notes            | No       | Optional notes for the exercise. |
| Metcon Type      | If metcon| `fortime`, `amrap`, `emom`, or `nft`. |
| Metcon Cap       | If metcon| Time cap, e.g. "12 min". |
| Metcon Movements | If metcon| Movements description, e.g. "10 Burpees \| 15 KB Swing". |

**Order**: Rows with the same **Week** and **Day** form that day's workout. Order of rows = order in the app.

**Example (strength):**

| Week | Day | Day Title | Type    | Exercise    | Target Sets | Target Reps | Target Weight | Rest (sec) | Notes |
|------|-----|-----------|---------|-------------|-------------|-------------|---------------|------------|-------|
| 1    | 1   | Upper     | strength| Bench Press | 3           | 5           | 135           |            |       |
| 1    | 1   | Upper     | strength| Bench Press | 3           | 5           | 135           |            |       |
| 1    | 1   | Upper     | strength| Bench Press | 3           | 5           | 135           |            |       |

(One row per set, or one row per exercise with sets implied — see "Sets" below. The app can interpret either: multiple rows same exercise = multiple sets, or one row with Target Sets = 3 and the app creates 3 set rows.)

**Note on sets**: The script can represent sets as multiple rows (one per set) with same Exercise, or one row per exercise with "Target Sets" defining how many set rows to show. The template example uses one row per set for clarity; the Apps Script will normalize to what the app expects (list of sets per exercise).

---

## 2. Log (single sheet named "Log")

Columns (row 1 = header):

| Column      | Required | Meaning |
| ----------- | -------- | ------- |
| Routine     | Yes      | Tab name (e.g. "PPL"). |
| Week        | Yes      | Week number. |
| Date        | Yes      | YYYY-MM-DD. |
| Day         | Yes      | Day number. |
| Exercise    | Yes      | Exercise name. |
| Set#        | Yes      | Set number (1, 2, 3, …). |
| Weight      | No       | Logged weight (lbs). |
| Reps        | No       | Logged reps. |
| MetconScore | No       | Metcon result (e.g. "5 rds"). |
| MetconTime  | No       | Metcon time (e.g. "8:30"). |
| Notes       | No       | Optional. |

**Key for updates**: (Routine, Date, Week, Day, Exercise, Set#). When the app updates a set, the script finds or creates the row with this key and sets Weight/Reps.

---

## 3. Completion (single sheet named "Completion")

Columns (row 1 = header):

| Column  | Required | Meaning |
| ------- | -------- | ------- |
| Routine | Yes      | Tab name. |
| Week    | Yes      | Week number. |
| Day     | Yes      | Day number. |
| Date    | Yes      | YYYY-MM-DD when the day was marked complete. |
| Notes   | No       | Session notes (saved when user marks day complete). |

One row per (Routine, Week, Day, Date). Used to compute "last completed" → "next" day and to load/save session notes.

---

## 4. Additions (single sheet named "Additions")

Columns (row 1 = header):

| Column        | Required | Meaning |
| ------------- | -------- | ------- |
| Routine       | Yes      | Tab name. |
| Day           | Yes      | Day number (no Week — same additions for every week's that day). |
| Exercise      | Yes      | Exercise name. |
| Type          | Yes      | strength, metcon, or circuit. |
| Target Sets   | Yes      | Number of sets. |
| Target Reps   | Yes      | Reps or "MAX", etc. |
| Target Weight | No       | Suggested weight. |
| Notes         | No       | Optional. |
| Metcon Type   | If metcon| fortime, amrap, emom, nft. |
| Metcon Cap    | If metcon| e.g. "12 min". |
| Metcon Movements | If metcon | e.g. "10 Burpees \| 15 KB Swing". |

When the user adds an exercise in the app, a row is appended here. When they "remove" it, the app only hides it for that session (no row deleted). So Additions only ever grows (or you can manually delete rows in the sheet if you want to permanently remove an added exercise).

---

## 5. Example: minimal Plan for one routine

Routine tab name: **"Main"**

| Week | Day | Day Title | Type    | Exercise    | Target Sets | Target Reps | Target Weight | Rest (sec) | Notes |
|------|-----|-----------|---------|-------------|-------------|-------------|---------------|------------|-------|
| 1    | 1   | Day 1     | strength| Back Squat  | 3           | 5           | 135           |            |       |
| 1    | 1   | Day 1     | strength| Back Squat  | 3           | 5           | 135           |            |       |
| 1    | 1   | Day 1     | strength| Back Squat  | 3           | 5           | 135           |            |       |
| 1    | 1   | Day 1     | strength| Bench Press | 3           | 5           | 115           |            |       |
| 1    | 1   | Day 1     | strength| Bench Press | 3           | 5           | 115           |            |       |
| 1    | 1   | Day 1     | strength| Bench Press | 3           | 5           | 115           |            |       |

Alternative: one row per exercise with "Target Sets" = 3; the script expands to 3 set rows when returning data. The Apps Script in this project will accept **one row per set** (same Exercise repeated) for simplicity.

---

## 6. How to use this template

1. Create a new Google Sheet.
2. Create a tab for each routine; name it anything except "Log", "Additions", "Completion".
3. In each routine tab, add the Plan header row and data rows (Week, Day, Type, Exercise, Target Sets, Target Reps, etc.).
4. Create three more sheets named exactly **Log**, **Additions**, and **Completion** with the headers above (no data required initially).
5. In the sheet, go to Extensions → Apps Script, paste the provided `Code.gs`, deploy as Web app (Execute as: Me, Who has access: Anyone). Copy the Web app URL and paste it in the Gym App settings.
