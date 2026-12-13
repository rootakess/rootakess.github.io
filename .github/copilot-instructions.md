# Copilot instructions

## Project structure

- This is a static GitHub Pages site made primarily of standalone HTML files.
- Keep pages self-contained and use plain HTML, CSS, and JavaScript. Do not add a framework, build step, or dependency unless the task needs it.
- Keep pages lightweight. Load large or optional libraries only when the related feature is used.
- Follow the existing dark visual style and make new controls responsive and accessible.

## Editing

- Make small, focused changes and preserve existing content and behavior.
- Keep code easy to read and group related settings together so they are easy to find and edit.
- Use clear names, validate user-provided files and input, and show useful errors rather than silently failing.
- For a new tool page, add its entry to the products list in `index.html` when appropriate.
- Browser-based file tools should process files locally and clearly state format limitations. Do not upload user files unless explicitly requested.

## Validation

- Check inline JavaScript syntax and run `git diff --check`.
- Test the changed page and its main interaction when browser testing is available.
- Do not claim a conversion or download works unless that behavior was actually tested.

## AI coding assistant requests

- Before recommending model fine-tuning, consider whether repository instructions, relevant code context, or retrieval from project documentation would solve the need.
- Recommend fine-tuning only when there is a specific remaining need, suitable example data, and a way to evaluate the result. Explain the required data, compute, privacy, and maintenance tradeoffs.
