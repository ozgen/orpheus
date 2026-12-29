# Swift Review Focus

Identify Swift version, language mode, supported OS versions, framework, and concurrency settings. Compiler enforcement and available APIs vary across these choices.

- Trace actor isolation and shared mutable state through callbacks and tasks. Confirm the executor or actor expected by UI and framework operations.
- Check task ownership, structured versus unstructured work, cancellation, and cleanup. Examine what happens when the view, owner, or request disappears.
- Follow strong captures, reference cycles, delegates, observers, and subscriptions to actual retention and release paths. Avoid blanket recommendations for weak captures.
- Inspect optionals, forced casts, and forced error handling against reachable inputs and established invariants.
- Check state updates across suspension points and repeated lifecycle callbacks for stale or duplicated effects.
- Review API availability, Objective-C interoperability, serialization, and mixed-version consumers when the change affects them.
- Use existing Swift Package Manager or Xcode schemes and tests. State when simulator, device, signing, or platform access prevents verification.

References: [Swift concurrency](https://docs.swift.org/swift-book/documentation/the-swift-programming-language/concurrency/), [automatic reference counting](https://docs.swift.org/swift-book/documentation/the-swift-programming-language/automaticreferencecounting/).
