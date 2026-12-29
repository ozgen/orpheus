# Helm and Kubernetes Review Focus

Identify chart dependencies, Helm version, target Kubernetes versions, values schema, overlays, and deployment conventions. YAML alone does not identify a Kubernetes resource; inspect its context and schema.

- Review the rendered resources for relevant values combinations as well as templates. Trace missing, empty, zero, and false values through defaulting and conditionals.
- Match selectors, labels, resource names, namespaces, service ports, container ports, configuration keys, and secret references across manifests and application consumers.
- Examine upgrade compatibility, immutable fields, ownership, hooks, and names that could create replacement objects or leave stale resources.
- Review readiness, liveness, startup, termination, and rollout behavior against the actual workload. Identify concrete availability impact instead of insisting that every workload use the same probes or replica count.
- Assess requests, limits, autoscaling, disruption settings, access, and exposure using documented workload requirements. Do not invent CPU, memory, timeout, or availability targets.
- Check API availability against the declared cluster versions and dependencies. A local render does not prove server-side acceptance or production behavior.
- Use existing chart checks, `helm lint`, and local rendering where dependencies are available. Inspect chart behavior and command flags first; avoid cluster access, install/upgrade operations, hooks execution, and server-connected dry runs unless explicitly requested.
- Compare rendered output before and after the change when feasible. Report missing values or cluster information as limits rather than fabricating a deployment context.

References: [Helm template debugging](https://helm.sh/docs/chart_template_guide/debugging/), [Kubernetes Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/), [container probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/).
