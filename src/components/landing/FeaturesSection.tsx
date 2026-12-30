import type { ReactNode } from 'react';
import { GitBranch, CheckCircle2, Sparkles } from "lucide-react";
import { ProjectSetupWalkthrough } from "./ProjectSetupWalkthrough";
import { GithubSyncWalkthrough } from "./GithubSyncWalkthrough";
import { SmartCalendarWalkthrough } from "./SmartCalendarWalkthrough";
import { MultiplayerWalkthrough } from "./MultiplayerWalkthrough";
import { BuiltinChatWalkthrough } from "./BuiltinChatWalkthrough";
import { FocusedNotificationsWalkthrough } from "./FocusedNotificationsWalkthrough";

/** Moving pictures of the app. Their words change all the time and say nothing that the text does not. */
const Picture = ({ children }: { children: ReactNode }) => (
  <div data-picture aria-hidden="true" inert className="contents">{children}</div>
);

const FeaturesSection = () => {
  return (
    <section id="features" className="py-10 md:py-28 scroll-mt-20 px-4 sm:px-6">
      <div className="container mx-auto px-4">
        {/* Everything to ship faster Header & Bento Box Grid (Hidden on mobile) */}
        <div className="hidden md:block mb-20">
          <div className="max-w-2xl mx-auto text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold text-foreground mb-4">
              Everything to ship faster
            </h2>
            <p className="text-lg text-muted-foreground">
              From AI-powered planning to GitHub integration—the tools your team needs,
              without the bloat.
            </p>
          </div>

          {/* Bento Box Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
            {/* AI Project Setup - Interactive Walkthrough */}
            <div className="lg:col-span-8 group p-6 sm:p-8 glass-card flex flex-col md:flex-row items-center gap-8 overflow-hidden relative min-h-[400px]">
              <div className="absolute inset-0 bg-secondary/30 pointer-events-none" />
              
              <div className="flex-1 space-y-4 relative z-10">
                <div className="w-12 h-12 rounded-2xl bg-background border-0 flex items-center justify-center mb-2 shadow-sm" style={{ boxShadow: 'var(--shadow-sm), var(--glass-bevel)' }}>
                  <Sparkles className="w-5 h-5 text-foreground/80" />
                </div>
                <h3 className="text-2xl font-bold text-foreground">
                  AI Project Setup
                </h3>
                <p className="text-muted-foreground text-base leading-relaxed max-w-sm font-light">
                  Describe your idea and get a complete project structure, workflows, and task breakdown in seconds. Watch it happen live.
                </p>
              </div>
              
              <div className="flex-[1.5] w-full flex justify-center lg:justify-end relative z-10 px-4 sm:px-8">
                 <Picture><ProjectSetupWalkthrough /></Picture>
              </div>
            </div>

            {/* GitHub Sync - Interactive Walkthrough */}
            <div className="lg:col-span-4 group p-6 sm:p-8 glass-card flex flex-col relative overflow-hidden">
               <div className="absolute inset-0 bg-secondary/30 pointer-events-none" />
               <div className="w-12 h-12 rounded-2xl bg-background border-0 flex items-center justify-center mb-6 shadow-sm" style={{ boxShadow: 'var(--shadow-sm), var(--glass-bevel)' }}>
                  <GitBranch className="w-5 h-5 text-foreground/80" />
                </div>
                <h3 className="text-xl font-bold text-foreground mb-3">
                  GitHub Sync
                </h3>
                <p className="text-muted-foreground text-sm leading-relaxed mb-6 font-light">
                  Connect repositories and auto-complete tasks when commits are pushed. Your code drives your workflow.
                </p>
                
                <div className="mt-auto w-full relative z-10 flex justify-center px-4 sm:px-8">
                   <Picture><GithubSyncWalkthrough /></Picture>
                </div>
            </div>
          </div>
        </div>

        {/* Real-Time Notes */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center py-10 md:py-16 border-t border-border">
          <div className="order-2 lg:order-1">
            <div className="relative z-10 flex justify-center lg:justify-start">
              <div className="w-full max-w-lg flex justify-center relative px-4 sm:px-8">
                <Picture><MultiplayerWalkthrough /></Picture>
              </div>
            </div>
          </div>
          <div className="order-1 lg:order-2">
            <h2 className="text-2xl md:text-3xl font-bold mb-4 text-foreground">
              Real-Time Notes
            </h2>
            <p className="text-muted-foreground mb-6 leading-relaxed font-light">
              Collaborate on documents with conflict-free block editing. Real-time cursors and task linking keep everyone on the same page.
            </p>
            <div className="space-y-2.5">
              {["Conflict-free CRDT editing", "Live cursors & presence", "Slash commands for tasks"].map((item) => (
                <div key={item} className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <span className="text-foreground text-sm">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Smart Calendar */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center py-10 md:py-16 border-t border-border">
          <div>
            <h3 className="text-2xl md:text-3xl font-bold text-foreground mb-4">
              Smart Calendar
            </h3>
            <p className="text-muted-foreground mb-6 leading-relaxed font-light">
              See your team's schedule at a glance. Plan sprints, set deadlines, and balance workloads effectively.
            </p>
            <div className="space-y-2.5">
              {["Weekly schedule view", "Deadline tracking", "Workload visibility"].map((item) => (
                <div key={item} className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <span className="text-foreground text-sm">{item}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="relative z-10 flex justify-center lg:justify-end">
            <div className="w-full max-w-sm flex justify-center relative px-4 sm:px-8">
              <Picture><SmartCalendarWalkthrough /></Picture>
            </div>
          </div>
        </div>

        {/* Built-in Chat */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center py-10 md:py-16 border-t border-border">
          <div className="order-2 lg:order-1">
            <div className="relative z-10 flex justify-center lg:justify-start">
              <div className="w-full max-w-sm flex justify-center relative px-4 sm:px-8">
                <Picture><BuiltinChatWalkthrough /></Picture>
              </div>
            </div>
          </div>
          <div className="order-1 lg:order-2">
            <h2 className="text-2xl md:text-3xl font-bold mb-4 text-foreground">
              Built-in Chat
            </h2>
            <p className="text-muted-foreground mb-6 leading-relaxed font-light">
              Discuss tasks, share files, and schedule calls—all without leaving the project context.
            </p>
            <div className="space-y-2.5">
              {["Contextual threads", "File sharing", "Instant meetings"].map((item) => (
                <div key={item} className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <span className="text-foreground text-sm">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Focused Notifications */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center py-10 md:py-16 border-t border-border">
          <div>
            <h3 className="text-2xl md:text-3xl font-bold text-foreground mb-4">
              Focused Notifications
            </h3>
            <p className="text-muted-foreground mb-6 leading-relaxed font-light">
              Get notified about what matters. Email and in-app alerts for assignments, deadlines, and updates.
            </p>
            <div className="space-y-2.5">
              {["Smart filtering", "Custom triggers", "Actionable alerts"].map((item) => (
                <div key={item} className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <span className="text-foreground text-sm">{item}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="relative z-10 flex justify-center lg:justify-end">
            <div className="w-full max-w-sm flex justify-center relative px-4 sm:px-8">
              <Picture><FocusedNotificationsWalkthrough /></Picture>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default FeaturesSection;
