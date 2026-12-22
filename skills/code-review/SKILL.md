---
name: code-review
description: Full codebase review — bugs, improvements, setup verification, and feature completeness report
disable-model-invocation: true
argument-hint: "[focus area]"
---

Perform a comprehensive codebase review of this project. Cover the following areas:

## 1. Bugs & Correctness
- Identify bugs, logic errors, race conditions, and unhandled edge cases
- Flag anything obviously broken or likely to fail at runtime

## 2. Code Quality
- Call out code smells, dead code, unnecessary complexity, or inconsistencies
- Note any security concerns (hardcoded secrets, injection risks, etc.)

## 3. Setup & Onboarding
- Read the README (or equivalent setup docs) and verify that a new user following the instructions would get the project running out of the box
- Flag missing steps, wrong commands, undocumented dependencies, or assumptions about the user's environment

## 4. Leaked Local/Private Config
- Check for hardcoded local paths, personal API keys, machine-specific config, or anything that shouldn't be in an open-source repo
- Verify `.gitignore` covers sensitive files

## 5. Feature Completeness Report
Produce a table of all features/modules with their status:

| Feature | Status | Notes |
|---------|--------|-------|
| ... | Complete / Partial / Buggy / Missing | ... |

## Output Format
Write a single structured report with sections matching the areas above. Be direct — state what's wrong and where (file:line). Skip praise. If $ARGUMENTS specifies a focus area, prioritize that but still cover everything.
