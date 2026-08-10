const BLOCKING_SEVERITIES = new Set(['high', 'critical']);

export function evaluateAudit(audit, policy, now = new Date()) {
  const advisories = Object.values(audit.advisories ?? {});
  const exceptions = policy.exceptions ?? [];
  const accepted = [];
  const blocked = [];

  for (const advisory of advisories) {
    if (!BLOCKING_SEVERITIES.has(advisory.severity)) continue;

    const paths = (advisory.findings ?? []).flatMap((finding) => finding.paths ?? []);
    const exception = exceptions.find(
      (candidate) =>
        candidate.advisoryId === advisory.github_advisory_id &&
        candidate.package === advisory.module_name &&
        candidate.severity === advisory.severity,
    );

    const expiry = exception ? new Date(`${exception.expiresOn}T23:59:59.999Z`) : null;
    const pathsAreAllowed =
      exception &&
      paths.length > 0 &&
      paths.every((path) => exception.allowedPaths.some((allowed) => path === allowed));
    const exceptionIsCurrent = expiry && !Number.isNaN(expiry.valueOf()) && now <= expiry;

    const finding = {
      advisoryId: advisory.github_advisory_id ?? String(advisory.id),
      package: advisory.module_name,
      severity: advisory.severity,
      paths,
      patchedVersions: advisory.patched_versions,
    };

    if (exception && pathsAreAllowed && exceptionIsCurrent) {
      accepted.push({ ...finding, expiresOn: exception.expiresOn, owner: exception.owner });
    } else {
      blocked.push({
        ...finding,
        reason: !exception
          ? 'no approved exception'
          : !pathsAreAllowed
            ? 'dependency path is outside the approved scope'
            : 'exception is invalid or expired',
      });
    }
  }

  return { accepted, blocked };
}

export function evaluateLicenses(inventory, policy) {
  const allowed = new Set(policy.allowed ?? []);
  const deniedFamilies = policy.deniedFamilies ?? [];
  const entries = Object.entries(inventory).map(([license, packages]) => ({
    license,
    packages: Array.isArray(packages) ? packages : [packages],
  }));

  return {
    accepted: entries.filter(({ license }) => allowed.has(license)),
    blocked: entries
      .filter(({ license }) => !allowed.has(license))
      .map(({ license, packages }) => ({
        license,
        packages,
        reason: deniedFamilies.some((family) => license.toUpperCase().includes(family))
          ? 'explicitly denied license family'
          : 'license is not on the reviewed allowlist',
      })),
  };
}
