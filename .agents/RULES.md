# Agent Rules — Lanbeb Bot

## Mode
- **Passive coding session.** Agent implements autonomously; user reviews at stage boundaries only.
- Ask questions only if blocked. Never go beyond the current stage.

## Workflow
1. Follow `IMPLEMENTATION_PLAN.md` strictly — task by task, stage by stage.
2. Make small, focused commits after each completed task.
3. Update `PROGRESS_TRACK.md` after every task (mark status, add notes).
4. **Stop at the end of each stage** and wait for user approval before proceeding.
5. Keep replies short. No essays.

## Constraints
- No features, code, or dependencies that are not requested or planned for the current stage.
- No extra npm dependencies without a documented reason in `ARCHITECTURE.md` § Decisions.
- No secrets, tokens, or credentials in git — ever. Use `.env` and `.env.example`.
- `.env` is in `.gitignore`.

## Code Standards
- TypeScript strict mode.
- Core logic (services, models, types) must be independent of Telegram/grammY.
- Handlers in `bot/` are thin wrappers that call core logic.
- All dates handled in `Africa/Addis_Ababa` timezone.
- Currency amounts in integer birr — no floats.

## Testing
- Each task has manual test steps in `IMPLEMENTATION_PLAN.md`.
- Run the defined test before marking a task complete.
