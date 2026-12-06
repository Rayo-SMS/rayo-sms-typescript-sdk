## Summary

<!-- Briefly describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] Enhancement / New feature (non-breaking change that adds functionality)
- [ ] Breaking change (fix or feature that would cause existing functionality to change)
- [ ] Documentation update

## Checklist

- [ ] Tests have been added or updated in `tests/`
- [ ] `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run build` and `npm run check:package` pass locally
- [ ] `src/` uses no runtime dependencies and no `node:` modules
- [ ] `src/generated/openapi.ts` was regenerated with `npm run generate:types`, not edited by hand
- [ ] Documentation (`README.md`) has been updated if public APIs changed
- [ ] `CHANGELOG.md` has an entry under `[Unreleased]` if users of the SDK can notice the change
- [ ] No specific business domain names (use `<base-url>`) or real credentials/phone numbers are included
