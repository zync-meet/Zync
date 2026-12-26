import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/landing/Footer";
import { Separator } from "@/components/ui/separator";

const PrivacyPolicy = () => {
  return (
    // What: Main container with minimum full viewport height and theme background.
    // Why: Ensures the page spans the screen and maintains visual consistency.
    <div className="min-h-screen bg-background flex flex-col">
      {/* What: The site's top navigation bar.
          Why: Allows users to navigate to other parts of the site from the policy page. */}
      <Navbar />
      {/* What: Main content area with padding and constrained maximum width.
          Why: Provides a clean, readable layout for text-heavy content like a privacy policy. */}
      <main className="flex-1 container mx-auto px-6 pt-32 pb-20 max-w-2xl">
        <div className="space-y-6">
          <div className="space-y-2">
            <h1 className="text-4xl font-extrabold tracking-tight lg:text-5xl">Privacy Policy</h1>
            <p className="text-muted-foreground text-lg">
              Transparency about how we handle your data.
            </p>
          </div>

          <Separator className="my-8" />

          <div className="prose prose-gray dark:prose-invert max-w-none space-y-6 leading-relaxed">
            <p className="text-lg leading-7">
              We only use user data for internal project collaboration.
            </p>

            <p className="leading-7">
              User data such as name, email, and activity logs are used solely to
              provide authentication, workspace management, and collaboration features.
              We do not sell user data.
            </p>

            <p className="leading-7">
              Some features need another service. When you connect GitHub, tasks and Issues are
              exchanged with your repository. When you use an AI feature, the project
              description, architecture and task titles, your messages to the assistant and, for
              an architecture, files of your repository are sent to an AI service (Groq, Kilo or
              Google Gemini). Commit messages may be sent too, to link them to tasks. Code and commit
              messages from private repositories are not sent to AI services that may keep them.
            </p>

            <p className="leading-7">
              Chat messages and files are stored on our server and shown only to members of the chat.
              So Zync works offline, your browser keeps copies of your projects, tasks and the notes
              you opened. Signing out removes the lists; notes you opened and changes that are not
              sent yet stay in that browser until you clear its site data.
            </p>

            <p className="leading-7">
              When something in Zync breaks, we may send an error report to Sentry: the error, the
              place in our code and which page was open. It does not hold your name, your email
              address or anything you wrote.
            </p>

            <p className="leading-7">
              You can delete your account in Settings, under Security. Your personal data is removed.
              Projects and teams with other members get a new owner. Your messages in group and
              project chats and your task comments stay, without your name.
            </p>

            <p className="font-medium">
              This application is intended for internal or personal organizational use only.
            </p>

            <div className="pt-8">
              <p className="text-sm text-muted-foreground">
                Last updated: {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
              </p>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default PrivacyPolicy;
