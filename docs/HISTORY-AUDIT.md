# Private repository history and log audit

The source ZIP contains no original `.git` history, workflow logs, releases or repository settings. A preliminary text scan found no matching private-key headers, common GitHub/AWS token signatures, JWTs, credential-bearing HTTP URLs or the known internal infrastructure address range. This is not a complete secret scan. Do not change visibility until the real repository has been reviewed.

## 1. Scan the actual remote and working tree

Run locally in a trusted checkout with GitHub access. Install Gitleaks from its official release and authenticate GitHub CLI (`gh auth login`) separately; never paste a token into a shell command, URL, or shared report. Use a private temporary directory outside the repository.

```sh
umask 077
AUDIT_DIR=$(mktemp -d)
REMOTE=$(git remote get-url origin)
# If the remote URL embeds credentials, stop and replace it with a normal SSH/HTTPS URL first.
git clone --mirror "$REMOTE" "$AUDIT_DIR/repo.git"
git -C "$AUDIT_DIR/repo.git" rev-parse --is-shallow-repository
# Must be false. Inspect the fetched refs and compare against the remote.
git -C "$AUDIT_DIR/repo.git" for-each-ref --format='%(refname)'
gitleaks git --log-opts='--all --full-history -m' --redact=100 "$AUDIT_DIR/repo.git"
gitleaks dir --redact=100 .
# Historical asset paths, including removed files; inspect older names and copies as well.
git -C "$AUDIT_DIR/repo.git" log --all --full-history --name-only --format= -- '*.png' '*.jpg' '*.jpeg' '*.svg' '*.ico' '*.icns' '*.webp'
```

A mirror covers fetched refs only. Review PR heads/merge refs, orphaned objects, closed PR diffs, forks, release archives and Git LFS objects separately where applicable. Check binary/archive content and private operational details that pattern scanners may miss. Treat scanner findings and scanner errors as blockers until investigated. Do not commit scan output or make blanket exclusions for test fixtures.

## 2. Review Actions logs and repository content

Set `REPO` to the actual `OWNER/REPO` after confirming `gh auth status`. The following Bash example enumerates available runs and attempts, saves logs locally, scans the resulting text, and records failed downloads rather than silently treating them as clean. No logs are uploaded or deleted. Use a trusted Bash shell and a private directory.

```bash
REPO=OWNER/REPO
mkdir -p "$AUDIT_DIR/logs"
gh api --paginate "repos/$REPO/actions/runs?per_page=100" \
  --jq '.workflow_runs[] | [.id, .run_attempt] | @tsv' > "$AUDIT_DIR/runs.tsv"
# Stop if enumeration fails; compare counts with GitHub and inspect any pagination/retention gaps.
while IFS=$'\t' read -r run attempts; do
  [[ "$run" =~ ^[0-9]+$ && "$attempts" =~ ^[0-9]+$ ]] || { echo 'Invalid run metadata' >&2; break; }
  for ((attempt=1; attempt<=attempts; attempt++)); do
    if ! gh run view "$run" --repo "$REPO" --attempt "$attempt" --log > "$AUDIT_DIR/logs/$run-$attempt.txt" 2> "$AUDIT_DIR/log-error-$run-$attempt.txt"; then
      printf '%s\t%s\n' "$run" "$attempt" >> "$AUDIT_DIR/missing-logs.tsv"
    fi
  done
done < "$AUDIT_DIR/runs.tsv"
gitleaks dir --redact=100 "$AUDIT_DIR/logs"
```

Missing/expired logs, partial output and skipped attempts are not a clean audit. Where CLI logs omit jobs, inspect/download the original log archives in GitHub. Inspect artifact and release attachments, issues, PR comments, discussions, wiki, Actions caches and variables, deployment records and contributor email/privacy settings. Review exposed internal hosts, signing credentials, download URLs, and PII manually. Do not share raw logs or credentials. Clean up the private audit directory after retaining the necessary sanitized findings.

## 3. Remediate and approve

- Rotate/revoke any exposed credentials first. Remove sensitive logs/artifacts after evidence retention and authorization. For Git history remediation, use GitHub's documented sensitive-data removal process with a backup and explicit approval; never force-push automatically.
- The two former product photos have been removed from the current snapshot. Historical copies must have confirmed redistribution rights or be excluded from the history that will be made public. Review the replacement reference-based illustrations separately. Attribution alone is insufficient; see [third-party notices](../THIRD-PARTY-NOTICES.md). Removing them in a new commit is insufficient. An alternative is a new public repository starting from a fully audited clean snapshot with no private history; retain the old repository privately and preserve required authorship/copyright notices. Review destination workflows and settings before the first push.
- Record the reviewed commit/ref list, scan dates/tool versions, missing scope, remediation and reviewer approval. Re-run on the exact publication candidate.
- Only after [license audit](LICENSE-AUDIT.md), [public repository checklist](PUBLIC-REPOSITORY.md), server-side checks and human approval should the owner change visibility. Do not publish official binaries until [release readiness](RELEASE-READINESS.md) is satisfied.

References: [Gitleaks](https://github.com/gitleaks/gitleaks), [GitHub workflow logs](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs), [removing sensitive data](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).
