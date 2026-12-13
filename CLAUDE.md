# BONNETS_STUDIO

This project is a static storefront deployed on Vercel directly from the `main` branch on GitHub.

## Workflow

After finishing any requested edit and verifying there are no broken image paths or JS errors, always:
1. Stage only the changed storefront files (never `.claude/launch.json`)
2. Commit with a clear message
3. Run `git push origin main` so Vercel publishes the update automatically

End git commit messages with:
Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>

End pull request descriptions with:
🤖 Generated with [Claude Code](https://claude.com/claude-code)