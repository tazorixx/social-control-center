import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import {
  GrowthPlatform,
  HookCategory,
  HookConceptItem,
  ResearchQueryInput,
} from "@/lib/growth/types";
import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";

export const ALL_HOOK_CATEGORIES: HookCategory[] = [
  "curiosity",
  "problem_solution",
  "educational",
  "storytelling",
  "contrarian",
  "emotional",
  "question",
  "mistake",
  "before_after",
  "number",
  "urgency",
];

export class HookStrategistAgent {
  async run(
    input: ResearchQueryInput & { topicContext?: string; sourceAttribution?: string }
  ): Promise<{
    hooks: HookConceptItem[];
    sourcesUsed: string[];
    confidenceScore: number;
  }> {
    const nowIso = new Date().toISOString();
    const db = getDb();
    const topic = input.topicContext || input.niche;
    const platform: GrowthPlatform = input.platforms?.[0] ?? "instagram";
    const format = platform === "instagram" ? "Reel / Carousel" : platform === "youtube" ? "YouTube Shorts" : "Post";
    const hashtags = [
      `#${input.niche.replace(/[^a-zA-Z0-9]/g, "")}`,
      "#ContentStrategy",
      "#GrowthTips",
      `#${platform}Tips`,
    ];

    const categoriesToGenerate: HookCategory[] = [
      "curiosity",
      "problem_solution",
      "educational",
      "storytelling",
      "contrarian",
      "question",
      "mistake",
      "before_after",
      "number",
    ];

    const hooks: HookConceptItem[] = [];

    const synth = await synthesizeWithZeroCostAI<
      Array<{
        category: HookCategory;
        hookText: string;
        alternativeHooks: string[];
        headlineOptions: string[];
      }>
    >({
      systemPrompt:
        "You are a Hook & Creative Strategist. Generate authentic, non-clickbait hooks across distinct styles.",
      userPrompt: `Topic: ${topic}. Audience: ${input.targetAudience}. Platform: ${platform}. Generate 1 item for each of: ${categoriesToGenerate.join(", ")}.`,
      deterministicFallback: () =>
        categoriesToGenerate.map((category) => {
          const templates: Record<HookCategory, { hook: string; alts: string[]; headlines: string[] }> = {
            curiosity: {
              hook: `Most teams in ${input.niche} overlook this simple shift in ${topic}.`,
              alts: [
                `Here is what actually changes results in ${topic}.`,
                `Why ${input.targetAudience} are rethinking ${topic} right now.`,
                `The quiet pattern behind top-performing ${topic} posts.`,
                `What nobody tells you when starting with ${topic}.`,
                `One detail in ${topic} that changes how people respond.`,
              ],
              headlines: [
                `The Overlooked ${topic} Shift`,
                `Why ${topic} Works Differently Now`,
                `Inside the ${topic} Pattern`,
              ],
            },
            problem_solution: {
              hook: `Struggling to get traction with ${topic}? Fix this bottleneck first.`,
              alts: [
                `If ${topic} feels inconsistent, start with this 3-step structure.`,
                `How to solve the #1 friction point in ${topic}.`,
                `Stop guessing on ${topic} — use this repeatable checklist.`,
                `The fastest way to simplify ${topic} for ${input.targetAudience}.`,
                `Turn low engagement in ${topic} around with one structural tweak.`,
              ],
              headlines: [
                `Fix Your ${topic} Bottleneck`,
                `A Practical ${topic} Reset`,
                `Solving ${topic} Friction`,
              ],
            },
            educational: {
              hook: `Here is the exact 3-part framework we use for ${topic}.`,
              alts: [
                `How ${topic} works, broken down in under 45 seconds.`,
                `A step-by-step breakdown of ${topic} for ${input.targetAudience}.`,
                `Save this ${topic} playbook before your next campaign.`,
                `The core principles behind reliable ${topic} results.`,
                `Everything you need to structure ${topic} clearly.`,
              ],
              headlines: [
                `The 3-Part ${topic} Framework`,
                `${topic} Explained Simply`,
                `Your ${topic} Playbook`,
              ],
            },
            storytelling: {
              hook: `Last month we tested a completely different approach to ${topic}—here is what happened.`,
              alts: [
                `How one audience question reshaped our entire ${topic} strategy.`,
                `The real story behind our latest ${topic} experiment.`,
                `What we learned after reviewing 20 real ${topic} examples.`,
                `From trial-and-error to a clear ${topic} workflow.`,
                `Why we stopped copying templates in ${topic}.`,
              ],
              headlines: [
                `What We Learned Testing ${topic}`,
                `Behind Our ${topic} Experiment`,
                `From Guesswork to Clarity in ${topic}`,
              ],
            },
            contrarian: {
              hook: `Unpopular opinion: posting more often won't fix ${topic}—clarity will.`,
              alts: [
                `Why common advice on ${topic} backfires for ${input.targetAudience}.`,
                `Stop chasing vanity metrics in ${topic}.`,
                `You don't need complex gear to win at ${topic}.`,
                `Why shorter isn't always better in ${topic}.`,
                `The myth holding ${input.targetAudience} back in ${topic}.`,
              ],
              headlines: [
                `Clarity Beats Volume in ${topic}`,
                `Rethinking ${topic} Advice`,
                `Why Common ${topic} Myths Fail`,
              ],
            },
            emotional: {
              hook: `It's exhausting putting hours into ${topic} and hearing crickets.`,
              alts: [
                `You don't have to burn out to stay consistent with ${topic}.`,
                `Why genuine connection beats polished perfection in ${topic}.`,
                `For every creator/team feeling stuck on ${topic} this week.`,
                `How to build ${topic} momentum without the overwhelm.`,
                `Real progress in ${topic} starts with one honest conversation.`,
              ],
              headlines: [
                `Sustainable ${topic} Without Burnout`,
                `Real Connection in ${topic}`,
                `Overcoming ${topic} Fatigue`,
              ],
            },
            question: {
              hook: `Which part of ${topic} takes your team the longest right now?`,
              alts: [
                `Have you tested this format for ${topic} yet?`,
                `What would change if your ${topic} workflow took half the time?`,
                `Are you measuring ${topic} by views or real conversations?`,
                `Which ${topic} myth do you still see everywhere?`,
                `What is the #1 question your audience asks about ${topic}?`,
              ],
              headlines: [
                `Your Biggest ${topic} Bottleneck?`,
                `Measuring What Matters in ${topic}`,
                `Community Check-In: ${topic}`,
              ],
            },
            mistake: {
              hook: `3 common ${topic} mistakes that quietly hurt audience trust.`,
              alts: [
                `Avoid this opening-line mistake in your next ${topic} post.`,
                `Why burying the main point kills retention in ${topic}.`,
                `The #1 mistake ${input.targetAudience} make with ${topic}.`,
                `Check your ${topic} drafts for these 3 friction points.`,
                `Why copying viral scripts word-for-word fails in ${topic}.`,
              ],
              headlines: [
                `3 ${topic} Mistakes to Avoid`,
                `Fix These ${topic} Retention Leaks`,
                `Why Generic ${topic} Fails`,
              ],
            },
            before_after: {
              hook: `Before: vague ${topic} updates. After: structured, audience-first storytelling.`,
              alts: [
                `Watch how a simple hook rewrite transforms this ${topic} post.`,
                `Before vs. After: structuring ${topic} for mobile readers.`,
                `How shifting from feature-talk to outcome-talk changed our ${topic}.`,
                `Same ${topic} idea, two completely different openings.`,
                `Turn a flat ${topic} announcement into an engaging story.`,
              ],
              headlines: [
                `Before & After: ${topic} Rewrite`,
                `Transforming ${topic} Storytelling`,
                `From Flat to Engaging in ${topic}`,
              ],
            },
            number: {
              hook: `5 practical ${topic} ideas you can test this week without paid ads.`,
              alts: [
                `3 signals to check before publishing your next ${topic} post.`,
                `4 repeatable formats working right now in ${topic}.`,
                `2 simple questions that sharpen any ${topic} hook.`,
                `7-minute ${topic} audit before you hit schedule.`,
                `3-second rule for stronger ${topic} openings.`,
              ],
              headlines: [
                `5 ${topic} Ideas for This Week`,
                `3 Signals Before You Publish`,
                `4 Formats Working in ${topic}`,
              ],
            },
            urgency: {
              hook: `With seasonal shifts underway, now is the window to plan your ${topic} series.`,
              alts: [
                `Plan your ${topic} calendar early before this cycle peaks.`,
                `This week's timely ${topic} conversation worth joining.`,
                `Why early, thoughtful ${topic} posts outperform late reactions.`,
                `Capture timely ${topic} questions while discussions are active.`,
                `Prepare your ${topic} assets ahead of upcoming industry dates.`,
              ],
              headlines: [
                `Timely ${topic} Window`,
                `Plan Ahead for ${topic}`,
                `Joining Active ${topic} Discussions`,
              ],
            },
          };

          const t = templates[category];
          return {
            category,
            hookText: t.hook,
            alternativeHooks: t.alts,
            headlineOptions: t.headlines,
          };
        }),
    });

    for (const entry of synth.data) {
      const item: HookConceptItem = {
        id: randomUUID(),
        category: entry.category,
        hookText: entry.hookText,
        alternativeHooks: entry.alternativeHooks,
        headlineOptions: entry.headlineOptions,
        structureTemplate: "1. Opening Hook (0-3s) -> 2. Core Insight / Proof -> 3. Practical Takeaway -> 4. Clear CTA",
        visualDirection: `Clean high-contrast title card ("${entry.headlineOptions[0] || topic}") + authentic visual walkthrough or carousel slides.`,
        captionTemplate: `${entry.hookText}\n\nKey takeaways for ${input.targetAudience}:\n• Focus on real audience questions\n• Keep formatting scannable\n• End with one clear next step`,
        ctaTemplate: `Save this for your next ${topic} post and share your thoughts below.`,
        hashtags,
        recommendedPlatform: platform,
        recommendedFormat: format,
        sourceAttribution: input.sourceAttribution || `Growth Strategist (${input.niche})`,
        isSaved: true,
      };

      db.prepare(`
        INSERT INTO growth_hooks_library (
          id, category, hook_text, headline_options, structure_template, visual_direction,
          caption_template, cta_template, hashtags, recommended_platform, recommended_format,
          source_attribution, is_saved, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(
        item.id,
        item.category,
        item.hookText,
        JSON.stringify(item.headlineOptions),
        item.structureTemplate,
        item.visualDirection,
        item.captionTemplate,
        item.ctaTemplate,
        JSON.stringify(item.hashtags),
        item.recommendedPlatform,
        item.recommendedFormat,
        item.sourceAttribution,
        nowIso
      );

      hooks.push(item);
    }

    return {
      hooks,
      sourcesUsed: [synth.engine],
      confidenceScore: 0.85,
    };
  }
}
