# Mini App UX implementation plan

## What to solve first

The current app starts on **My Challenges** beneath a profile block. The four top navigation buttons give **Browse**, **Log Reading**, and **My Balances** the same weight. Logging starts by selecting a challenge and may require additional choices before input. The existing screens provide the right workflows for the migration. The redesign prioritizes opening the app, seeing today's reading, and saving a log. [Current home and navigation](../src/mini-app/index.html) · [Current log flow](../src/mini-app/challenges.ts)

## Navigation alternatives

| Option | First screen | Navigation | Advantage and tradeoff |
| --- | --- | --- | --- |
| **A. Today first · approved** | Today's reading across active challenges, with the next action on each card | **Today · Challenges · Library** at the bottom. Profile opens from the avatar. | Fast daily use for returning readers. Needs useful empty and pending states on day one. |
| **B. Challenges first** | Active challenges, pending requests, and a prominent **Log today** shortcut | **Challenges · Library · Profile** at the bottom. Browse lives inside Challenges. | Suits owners and people who think in groups. The reader may still have to find a challenge before logging. |
| **C. Library first** | Currently reading books and **Continue reading** | **Library · Challenges · Profile** at the bottom. Continue opens the editor or a destination picker. | Suits a personal reading tracker. A book in multiple challenges needs a clear choice of where to log. |

A persistent sidebar takes width from the log form on phones. Use bottom tabs on phones and optionally a left rail for the same destinations on a wide desktop window. Use local tab controls within large screens only when they group related content, such as **Active**, **Pending**, and **Archived** within Challenges. Balances belong under an applicable challenge, with an overall summary reachable from Profile.

## Approved Today screen

| Reader state | First thing they see |
| --- | --- |
| First visit with a valid invite | Open the challenge preview directly. Show the schedule, commitments, penalties if enabled, and progress visibility before **Request to join**. |
| First visit without a challenge | Offer **Add a personal book**, **Join a challenge**, and **Create a challenge**. Explain how to use a friend's invite in one line. |
| Waiting for approval | Show the applicable challenge and **Pending approval**. Keep any independently active challenges available below. |
| One active challenge | Show the book, its completion bar and page position, and **Log today** or **Edit today's log**. Show **12 / 20 challenge pages today** separately. Put the challenge name on the card and use a secondary link to group progress. |
| Multiple active challenges | Show each relevant goal and its **Log today** action. Put tasks with reading left above completed ones, with stable ordering within each group. |
| Personal-only book | Show the same completion bar and allow **Log today**. Identify the entry as private in the editor. |
| Goal met | Keep the reading result visible and allow editing. Show the optional next action only if it helps the reader navigate. |

Use a quiet header with the screen title and avatar. On Today, the primary reading card can show book title, position, page count, and the action, with a progress indicator that includes text. Put owner management and the personal history one tap away from their relevant screens. Avoid decorative badges and repeat labels only when needed for navigation.

## Screen flows

| Task | Proposed path |
| --- | --- |
| Log or edit | **Today → Log today → Save**. The editor shows date, book, pages, and an optional note. For a book in a challenge, identify whether the pages count toward that challenge or only toward personal book progress. Indicate that approved members can see notes on challenge entries. A successful save returns updated totals and a clear edit action. With one eligible book, no picker appears. |
| Join with an in-progress book | **Invite or Browse → Preview → Pick or add book → Continue from page → Request to join**. Show the last page finished and next page. Return to a status that survives reopening. |
| Create and manage a challenge | **Challenges → Create**. Put core fields up front and group optional rules. Detail opens with **Overview**, **Members**, and applicable balances. Owners get **Manage** and a visible pending-request count. Confirm irreversible actions with the challenge name and the consequence. |
| View personal data | **Library → Reading, Completed, or History → Book detail**. Offer **Add a personal book**. Keep book progress, dated logs, and challenge labels together. Profile opens from the avatar with the Telegram identity and links to personal reading and balances. |
| See how another member is doing | **Challenge → Members → Member detail**. Show a compact group summary first. Include page counts and labels next to progress indicators. Apply the agreed privacy policy to notes and private reading history. |

## Design and delivery phases

1. **Approve a clickable prototype.** Use the same sample datasets for all three navigation options. Cover a first visit, a valid invite, one active challenge, multiple challenges, pending approval, and a completed goal. Compare the number of taps from launch to opening today's editor, how quickly readers find the Library, and whether owners can find Manage. The user chose Today first. Continue using the prototype to verify completion, personal logging, and challenge credit before changing the app.
2. **Build the approved shell and rehome existing flows.** Preserve tabs and scroll on Back. Make invite links go straight to the preview and support reopening on the correct screen where the launch context allows it. Define typography, spacing, surfaces, and button hierarchy. Verify light and dark modes, long names, labels, and keyboard overlap on a small phone. Design for comfortable touch targets, readable contrast, and status that does not depend on color.
3. **Replace the daily logging and join flows.** Make today's date the default, make book selection conditional, and keep optional inputs secondary. Show field errors beside the input. Preserve a draft during in-app navigation or a retry and confirm before discarding changed input. Test saving once, re-opening a saved record, handling an expired session, and recovering from a brief connection loss.
4. **Integrate owner, Library, and member screens.** Keep form placement, action priority, status labels, and empty states consistent. Test approved and unapproved accounts. Keep history readable at large record counts and validate the launch, Back and close behavior, and date inputs on physical Telegram clients through `@lanbeb_test_bot`.

**Approval target.** A returning reader with one active challenge and one book reaches the editor in one tap and saves in one tap after entering pages. A first-time invite recipient finds the request button, knows which page they are starting on, and can see what happened to their application. An owner can find approvals and challenge management from the challenge detail.
