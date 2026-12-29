# Third-party licenses

Orpheus is licensed under the GNU General Public License v3.0 (see `LICENSE`).

The universal VSIX excludes native provider tools. Users download them separately through Orpheus or use a supported local executable. The license notices below are retained for reference.

## @openai/codex

- Version: 0.177.4
- License: Apache License 2.0
- Source: https://github.com/openai/codex (`codex-cli` directory)

Used by Orpheus's Codex provider adapter (`src/providers/codex/`) solely for
platform-specific binary distribution: Orpheus resolves and spawns the
`codex` native binary that this package installs, and speaks directly to it
over its own documented JSON-RPC `app-server` protocol. Orpheus does not use
`@openai/codex`'s own CLI entry point or bundled agentic loop.

The published `@openai/codex` npm package does not ship a separate `LICENSE`
file in its tarball (verified directly against the installed package
contents): only a `package.json` `"license": "Apache-2.0"` field. The full
license text is reproduced below to satisfy Apache-2.0's attribution and
notice requirements.

---

                                 Apache License
                           Version 2.0, January 2004
                        https://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the
      purposes of this License, Derivative Works shall not include works
      that remain separable from, or merely link (or bind by name) to the
      interfaces of, the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including the
      original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or Derivative
          Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and do
          not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing
      the origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS


## jose 6.3.1

Bundled into the extension for OpenID Connect ID-token validation.

The MIT License (MIT)

Copyright (c) 2018 Filip Skokan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## @modelcontextprotocol/sdk 1.32.2

Bundled for Orpheus's local MCP server (agent discovery and task
delegation), used behind the `orpheus.mcpDelegationEnabled` setting (off by
default) as an alternative to Codex's experimental dynamic-tools mechanism.
Only the low-level `Server` class and plain-JSON-Schema tool definitions are
used — not the HTTP/SSE transports or the `zod`-based high-level wrapper.

MIT License

Copyright (c) 2024 Anthropic, PBC

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## @microsoft/copilot-sdk 2.0.14

- Version: 2.0.14 (wrapper package) + the matching `@microsoft/copilot-sdk-darwin-arm64` platform package for this development machine; seven further platform packages exist at the same version for other OS/architecture combinations.
- License (both packages, per their own `package.json` `"license"` field): MIT.
- Source: https://github.com/github/copilot-agent-runtime (`src/sdk/nodejs`)

Used only as a development dependency of `@microsoft/copilot-sdk`'s own TypeScript/JS code (bundled into `dist/extension.js` by esbuild, since it is pure JS). The platform-specific `@microsoft/copilot-sdk-<platform>-<arch>` packages are **never bundled, on any target, permanently** — see the resolved decision below.

**Bundling decision (resolved 2026-12-22): the platform-specific packages are permanently excluded.** The base package's own `package.json` declares `"license": "MIT"`, but each `@microsoft/copilot-sdk-<platform>-<arch>` platform package bundles the native in-process FFI runtime (`runtime.node`) plus a further proprietary component under separate terms:

- `OneAuthInterop.LICENSE.txt` (a Microsoft Software License Terms EULA covering an embedded Microsoft authentication library, `libMicrosoftAuthClientCore.dylib` on darwin-arm64) — §3(e) reads: *"you will not (and have no right to): ... share, publish, distribute, or lease the software, provide the software as a stand-alone offering for others to use, or transfer the software or this agreement to any third party."* This is an explicit, carve-out-free prohibition — unlike `@github/copilot`'s own license below, it grants no exception for bundling inside a larger application.
- `Unicode.LICENSE.txt` — permissive (Unicode License V3, MIT-equivalent in substance), no concern.
- Three independent precedents confirm this is a real, substantive distribution blocker, not an overcautious reading: Microsoft's internal `microsoft/scope` agent framework (GitHub issue #1366) gated shipping on this exact clause pending formal CELA/legal sign-off; Microsoft's own shipped `microsoft/skill-recorder` project has no direct dependency on any platform-specific Copilot SDK package and runs a `compliance:licenses` CI gate specifically for this; the third-party `kontourai/station` project puts all 8 platform packages in `ignoredOptionalDependencies` to avoid ever installing them.

`.vscodeignore` and `release.yml`'s VSIX validation both permanently exclude `@microsoft/copilot-sdk-<platform>-<arch>` — the release workflow fails the build if any such path appears in a packaged VSIX, on any target. See the `@github/copilot` entry below for how Copilot sessions actually run in production without this component.

## @github/copilot 1.0.127

- Version: 1.0.127
- License: own (non-OSS) license, reproduced below; the published package declares `"license": "SEE LICENSE IN LICENSE.md"` and ships that file directly in its tarball (verified by downloading and extracting it).
- Source: https://github.com/github/copilot-cli

Used by Orpheus's Copilot sign-in flow (`src/providers/copilot/copilotAuth.ts`) to drive the official `copilot login --device-code` subprocess — the same flow a user would run themselves, not a custom OAuth client. **Also used for ordinary chat execution** (resolved 2026-12-22): `src/providers/copilot/copilotRuntime.ts` resolves this same CLI binary, and `copilotAdapter.ts` connects to it via the SDK's officially supported `RuntimeConnection.forSpawnedStdio` transport (spawn the binary, speak JSON-RPC over its stdin/stdout) — verified directly against the SDK's own spawn logic and confirmed with a real device-code sign-in and session handshake. This never loads the in-process FFI runtime or its bundled OneAuth component at all, so Orpheus never possesses or redistributes that component, regardless of this package's own (permissive) redistribution terms. The universal package excludes this executable and all of its platform variants.

---

GitHub Copilot CLI License

1. License Grant
   Subject to the terms of this License, GitHub grants you a non‑exclusive, non‑transferable, royalty‑free license to install and run copies of the GitHub Copilot CLI (the "Software"). Subject to Section 2 below, GitHub also grants you the right to reproduce and redistribute unmodified copies of the Software as part of an application or service.

2. Redistribution Rights and Conditions
   You may reproduce and redistribute the Software only in accordance with all of the following conditions:
   The Software is distributed only in unmodified form;
   The Software is redistributed solely as part of an application or service that provides material functionality beyond the Software itself;
   The Software is not distributed on a standalone basis or as a primary product;
   You include a copy of this License and retain all applicable copyright, trademark, and attribution notices; and
   Your application or service is licensed independently of the Software.
   Nothing in this License restricts your choice of license for your application or service, including distribution under an open source license. This License applies solely to the Software and does not modify or supersede the license terms governing your application or its source code.

3. Scope Limitations
   This License does not grant you the right to:
   Modify, adapt, translate, or create derivative works of the Software;
   Redistribute the Software except as expressly permitted in Section 2;
   Remove, alter, or obscure any proprietary notices included in the Software; or
   Use GitHub trademarks, logos, or branding except as necessary to identify the Software.

4. Reservation of Rights
   GitHub and its licensors retain all right, title, and interest in and to the Software. All rights not expressly granted by this License are reserved.

5. Disclaimer of Warranty
   THE SOFTWARE IS PROVIDED "AS IS," WITHOUT WARRANTY OF ANY KIND, EXPRESS, IMPLIED, OR STATUTORY, INCLUDING WITHOUT LIMITATION WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON‑INFRINGEMENT. THE ENTIRE RISK ARISING OUT OF USE OF THE SOFTWARE REMAINS WITH YOU.

6. Limitation of Liability
   TO THE MAXIMUM EXTENT PERMITTED BY LAW, IN NO EVENT SHALL GITHUB OR ITS LICENSORS BE LIABLE FOR ANY DAMAGES ARISING OUT OF OR RELATING TO THIS LICENSE OR THE USE OR DISTRIBUTION OF THE SOFTWARE, WHETHER IN CONTRACT, TORT, OR OTHERWISE.

7. Termination
   This License terminates automatically if you fail to comply with its terms. Upon termination, you must cease all use and distribution of the Software.

8. Notice Regarding GitHub Services (Informational Only)
   Use of the Software may require access to GitHub services and is subject to the applicable GitHub Terms of Service and GitHub Copilot terms. This License governs only rights related to the Software and does not grant any rights to access or use GitHub services.

## marked 18.4.1

Bundled Markdown tokenizer, approved by the repository owner.

# License information

## Contribution License Agreement

If you contribute code to this project, you are implicitly allowing your code
to be distributed under the MIT license. You are also implicitly verifying that
all code is your original work. `</legalese>`

## Marked

Copyright (c) 2018+, MarkedJS (https://github.com/markedjs/)
Copyright (c) 2011-2018, Christopher Jeffrey (https://github.com/chjj/)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Markdown

Copyright © 2004, John Gruber
http://daringfireball.net/
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
* Neither the name “Markdown” nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

This software is provided by the copyright holders and contributors “as is” and any express or implied warranties, including, but not limited to, the implied warranties of merchantability and fitness for a particular purpose are disclaimed. In no event shall the copyright owner or contributors be liable for any direct, indirect, incidental, special, exemplary, or consequential damages (including, but not limited to, procurement of substitute goods or services; loss of use, data, or profits; or business interruption) however caused and on any theory of liability, whether in contract, strict liability, or tort (including negligence or otherwise) arising in any way out of the use of this software, even if advised of the possibility of such damage.

## @agentclientprotocol/sdk 2.15.0

- License: Apache License 2.0 (full text reproduced above).
- Source: https://github.com/agentclientprotocol/typescript-sdk
- Author: Zed Industries.

Bundled for the Gemini (Antigravity) provider's stable ACP v1 stdio transport.
Antigravity itself is a separately installed native executable and is not bundled.


## Engineering Skills

[ozgen/engineering-skills](https://github.com/ozgen/engineering-skills/tree/92568506e6973ab81479e3e251cf9bf1b9a93364) is included under the [MIT license](resources/engineering-skills/LICENSE). See the [upstream notices](resources/engineering-skills/THIRD_PARTY.md) and individual skill license directories.
