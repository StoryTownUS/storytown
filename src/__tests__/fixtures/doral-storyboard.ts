/**
 * Doral School Zone Safety Storyboard — Fixture
 *
 * Transcribed from the actual 9-scene storyboard document used in
 * production. This fixture verifies that /api/extract-document
 * classifies real structured content as confidence: 'structured'
 * with all 9 scenes populated.
 *
 * If this fixture fails to round-trip, the endpoint needs tuning
 * before Phase B can deliver the user-visible win.
 */

export const DORAL_STORYBOARD_TEXT = `
SCENE 1 — HOOK  0:00 – 0:07

VISUAL:
Slow motion child walking across crosswalk, car approaching.

ON SCREEN TEXT:
"A few seconds..."

---

SCENE 2 — POLICE INTRO  0:08 – 0:15

VISUAL:
Medium shot of Doral police officer, school zone speed limit 15 sign visible (flashing).

DIALOGUE (OFFICER):
"In a school zone... a few seconds can make all the difference."

---

SCENE 3 — REAL LIFE MOMENTS  0:16 – 0:30

VISUAL:
Quick cuts: parent drop-off, crossing guard with stop sign, students walking, flashing school zone speed limit 15 signs.

VOICEOVER (OFFICER):
"The City of Doral is strengthening safety around our schools with the School Zone Speed Detection system — RedSpeed."

---

SCENE 4 — EDUCATION TO ENFORCEMENT  0:31 – 0:42

VISUAL:
Graphic: speed limit 15 vs. a vehicle going 25 MPH (SPEEDING). Then cut to officer at camera.

DIALOGUE (OFFICER):
"We've focused on education and awareness. Beginning 11.2026, the program shifts to enforcement."

---

SCENE 5 — CONSEQUENCE  0:43 – 0:55

VISUAL:
Image of speed camera capturing a vehicle with digital "Citation Issued" graphic.

VOICEOVER (OFFICER):
"Drivers exceeding the speed limit in excess of 10 mph in active school zones may receive a citation."

---

SCENE 6 — WHEN CAMERAS ARE ACTIVE  0:56 – 1:05

VISUAL:
Infographic showing camera schedule:
• 30 MIN BEFORE school starts
• DURING school hours
• 30 MIN AFTER school ends
Cameras are active ONLY during these times.

DIALOGUE (OFFICER):
"Cameras are active only during school hours, 30 minutes before school, and 30 minutes after dismissal."

---

SCENE 7 — SCHOOLS WITH ACTIVE CAMERAS  1:06 – 1:12

VISUAL:
Quick shots of each school with names displayed:
• John I. Smith K-8 Center
• Eugenia B. Thomas K-6 Center
• Ronald Reagan Senior High School
• Renaissance Middle Charter School

VOICEOVER (OFFICER):
"At selected schools across our city..."

---

SCENE 8 — EMOTIONAL CLOSE  1:13 – 1:20

VISUAL:
Student safely crossing, officer helping, parent smiling proudly.

DIALOGUE (OFFICER):
"Slowing down isn't just a rule... it's protecting a life."

---

SCENE 9 — FINAL TAG  1:21 – 1:25

VISUAL:
City of Doral logo with officer in the background.

VOICEOVER (OFFICER):
"City of Doral. Your safety is our priority."
`.trim();

/**
 * Expected extraction result shape when the Doral storyboard
 * is processed with confidence: 'structured'.
 */
export const DORAL_EXPECTED = {
    confidence: 'structured' as const,
    sceneCount: 9,
    totalDurationSec: 85, // 1:25
    expectedSceneHeadings: [
        'HOOK',
        'POLICE INTRO',
        'REAL LIFE MOMENTS',
        'EDUCATION TO ENFORCEMENT',
        'CONSEQUENCE',
        'WHEN CAMERAS ARE ACTIVE',
        'SCHOOLS WITH ACTIVE CAMERAS',
        'EMOTIONAL CLOSE',
        'FINAL TAG',
    ],
    expectedCharacters: ['Officer'],
    expectedLocations: ['Doral', 'school zone'],
};
