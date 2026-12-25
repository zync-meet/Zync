/**
 * @fileoverview Privacy.tsx
 * @module Privacy
 *
 * ============================================================================
 * ZYNC ENTERPRISE ARCHITECTURE DOCUMENTATION
 * ============================================================================
 *
 * 1. ARCHITECTURAL CONTEXT
 * ----------------------------------------------------------------------------
 * This module is a critical component of the Zync platform's Client-Side Presentation & Logic Layer.
 * It is designed to operate within a highly scalable, distributed micro-services
 * or monolithic-hybrid architecture. The logic contained within this file has 
 * been strictly organized to adhere to SOLID principles, ensuring maintainability,
 * scalability, and ease of testing.
 *
 * 2. SECURITY CONSIDERATIONS
 * ----------------------------------------------------------------------------
 * - Data Sanitization: All inputs processed by this module must be sanitized
 *   to prevent Cross-Site Scripting (XSS) and SQL/NoSQL Injection attacks.
 * - Authentication: If this module handles sensitive user data, it assumes
 *   that the calling context has already verified the user's JWT or session token.
 * - Rate Limiting: High-frequency operations triggered by this file should be
 *   subject to API rate limiting to prevent Denial of Service (DoS) attacks.
 * - PII Handling: Personally Identifiable Information (PII) must never be
 *   logged in plaintext by this module.
 *
 * 3. PERFORMANCE & OPTIMIZATION
 * ----------------------------------------------------------------------------
 * - Time Complexity: Operations within this file are optimized for O(1) or O(n)
 *   where possible. Nested iterations should be strictly reviewed.
 * - Memory Management: Variables and closures should be properly scoped to 
 *   prevent memory leaks, especially in long-running Node.js processes or
 *   React component lifecycles.
 * - Caching: Redundant data fetching or heavy computations should leverage
 *   Redis (backend) or React Query / local state (frontend) caching mechanisms.
 *
 * 4. TESTING GUIDELINES
 * ----------------------------------------------------------------------------
 * - Unit Tests: Every exported function or component in this file must have 
 *   accompanying unit tests covering at least 90% of the code paths.
 * - Mocking: External dependencies (APIs, databases, third-party libraries)
 *   must be mocked using Jest to ensure deterministic test results.
 * - Integration: This module should be tested in conjunction with its immediate
 *   dependencies to verify data flow integrity.
 *
 * 5. ERROR HANDLING STRATEGY
 * ----------------------------------------------------------------------------
 * - Graceful Degradation: If a non-critical subsystem fails, this module should
 *   catch the error and fallback to a safe default state rather than crashing.
 * - Logging: All unhandled exceptions must be logged to the central monitoring
 *   system (e.g., Sentry, Datadog) with full stack traces and context.
 * - User Feedback: Frontend components must provide clear, localized error
 *   messages to the user without exposing sensitive technical details.
 *
 * 6. STATE MANAGEMENT (FRONTEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - If this is a React component, avoid prop drilling by leveraging Context API
 *   or global state stores (Zustand/Redux) for deeply nested state.
 * - Side effects (useEffect) must carefully manage their dependency arrays to
 *   prevent infinite render loops.
 *
 * 7. DATABASE INTERACTIONS (BACKEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - Queries must be indexed and optimized. Avoid N+1 query problems by using
 *   Prisma's include/select capabilities effectively.
 * - Database transactions should be used for all multi-step write operations
 *   to ensure ACID compliance and data consistency.
 *
 * ============================================================================
 * @author Chitkul Lakshya <consolemaster.app@gmail.com>
 * @copyright Copyright (c) 2026 Zync Meet. All rights reserved.
 * @license AGPL-3.0-only
 * ============================================================================
 */
import { Link } from "react-router-dom";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/landing/Footer";
import { Separator } from "@/components/ui/separator";

const Privacy = () => {
  return (
    // What: Main container with minimum full viewport height and theme background.
    // Why: Ensures the page spans the screen and maintains visual consistency.
    <div className="min-h-screen bg-background flex flex-col">
      {/* What: The site's top navigation bar.
          Why: Allows users to navigate to other parts of the site from the privacy page. */}
      <Navbar />
      {/* What: Main content area with padding and constrained maximum width.
          Why: Provides a clean, readable layout for text-heavy content like a privacy policy. */}
      <main className="flex-1 container mx-auto px-6 pt-32 pb-20 max-w-3xl">
        <div className="space-y-8">
          <div className="space-y-2">
            <Link
              to="/"
              className="text-sm text-foreground hover:text-foreground/90 transition-colors"
            >
              ← Back to Home
            </Link>
            <h1 className="text-4xl font-extrabold tracking-tight lg:text-5xl text-foreground">
              Privacy Policy
            </h1>
            <p className="text-muted-foreground text-sm">
              Last updated:{" "}
              {new Date().toLocaleDateString("en-US", {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </p>
          </div>

          <Separator className="my-8" />

          <div className="space-y-8 leading-relaxed text-muted-foreground">
            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Introduction
              </h2>
              <p>
                Zync (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) is a real-time
                collaboration desktop application designed to streamline team
                workflows. This Privacy Policy explains our practices regarding
                the collection, use, and disclosure of your information,
                including data received from Google APIs.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Information We Collect
              </h2>
              <p>
                To provide our core collaboration features, Zync collects the
                following information:
              </p>
              <div className="space-y-3 pl-4 border-l-2 border-border">
                <div>
                  <h3 className="font-medium text-foreground">
                    Google User Data
                  </h3>
                  <p className="mt-1">
                    When you connect your Google Account to Zync, we request
                    access to your <strong>Google Calendar</strong> data via
                    OAuth 2.0. The specific information we collect includes:
                    the titles, times and links of events in your main calendar,
                    and the email address of the connected Google account.
                  </p>
                </div>
                <div>
                  <h3 className="font-medium text-foreground">
                    Local Application Data
                  </h3>
                  <p className="mt-1">
                    Application settings (theme, notification preferences) and
                    technical logs stored locally on your device for debugging.
                  </p>
                </div>
                <div>
                  <h3 className="font-medium text-foreground">
                    Profile Information
                  </h3>
                  <p className="mt-1">
                    User profile data (display name, email, photo) is stored in
                    our database and Cloudinary for profile photos. This data is
                    used solely for authentication, workspace management, and
                    collaboration features.
                  </p>
                </div>
              </div>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Google Workspace API Usage
              </h2>
              <p>
                Zync uses Google OAuth to authenticate users and integrate with
                Google Calendar. We request the{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-sm">
                  https://www.googleapis.com/auth/calendar.events
                </code>{" "}
                scope solely to show your Google events in the Zync calendar, and
                to add your Zync meetings and the tasks given to you to your
                Google Calendar. Zync does not request, and does not have the ability
                to read, store, delete, or share your personal inbox data or
                existing emails. Your Google events are read when you open the
                calendar and are not saved in our database. Your browser may keep
                a copy until you sign out. We do not share or
                sell this information to third parties.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Google API &quot;Limited Use&quot; Disclosure
              </h2>
              <p>
                Zync&apos;s use and transfer to any other app of information
                received from Google APIs will adhere to the{" "}
                <a
                  href="https://developers.google.com/terms/api-services-user-data-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground hover:underline"
                >
                  Google API Services User Data Policy
                </a>
                , including the Limited Use requirements.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                How We Use Your Information
              </h2>
              <p>
                We use Google Calendar data exclusively to: (1) show your
                Google events in the Zync calendar, and (2) add and update your
                Zync meetings and tasks in Google Calendar. We do not use your Google Calendar data for marketing,
                profiling, or selling to third parties.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Data Retention and Deletion
              </h2>
              <p>
                The access key Google gives us is stored encrypted on our server
                and deleted when you disconnect Google Calendar. Events already
                added to your Google Calendar stay there. You can
                revoke Zync&apos;s access at any time via your{" "}
                <a
                  href="https://myaccount.google.com/permissions"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground hover:underline"
                >
                  Google Security Settings
                </a>
                .
              </p>
              <p>
                So Zync works offline, your browser keeps copies of your projects, tasks and the
                notes you opened. Signing out removes the lists; notes you opened and changes that
                are not sent yet stay in that browser until you clear its site data.
              </p>
              <p>
                You can delete your account in Settings, under Security. Your personal data is
                removed. Projects and teams with other members get a new owner. Your messages in
                group and project chats and your task comments stay, without your name.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Third-Party Disclosure
              </h2>
              <p>
                We do not share your personal information or Google Calendar
                data with third-party services, except as required to provide
                core functionality (e.g., Firebase for real-time
                synchronization, Cloudinary for profile photos) or as required
                by law.
              </p>
              <p>
                When something in Zync breaks, we may send an error report to Sentry:
                the error, the place in our code and which page was open. It does not
                hold your name, your email address or anything you wrote.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                GitHub and AI Services
              </h2>
              <p>
                If you connect GitHub, Zync reads the repositories you choose and, when
                Issues sync is on, exchanges tasks and Issues with them. If you use an AI
                feature, we send what it needs to an AI service (Groq, Kilo or Google
                Gemini): the project description, architecture and task titles, your messages to
                the assistant, and for an architecture the main files of your
                repository. Commit messages may be sent to link them to tasks. Code and commit
                messages from private repositories are not sent to AI services that may keep
                them. Google Calendar data is never sent to an AI service.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Security
              </h2>
              <p>
                We implement industry-standard security measures including
                encryption in transit (HTTPS/TLS) and Electron&apos;s context
                isolation and sandboxing to protect your local data.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Changes to This Policy
              </h2>
              <p>
                We may update this Privacy Policy from time to time. We will
                notify you of significant changes via the application or our
                official website.
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-semibold text-foreground">
                Contact
              </h2>
              <p>
                If you have questions about this Privacy Policy or our data
                practices, please contact us at{" "}
                <a
                  href="mailto:consolemaster.app@gmail.com"
                  className="text-foreground hover:underline"
                >
                  consolemaster.app@gmail.com
                </a>
                .
              </p>
            </section>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Privacy;
