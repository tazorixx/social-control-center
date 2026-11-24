import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { PostService } from "@/lib/services/post";
import { ApprovalService } from "@/lib/services/approval";

describe("Approval Workflow State Machine & Audit Trail Tests", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("advances post through full lifecycle: DRAFT -> PENDING_APPROVAL -> APPROVED", () => {
    const post = PostService.createPost({
      title: "Content for Review",
      masterContent: "Needs team signoff before release.",
      platforms: ["linkedin"],
    });
    expect(post.status).toBe("DRAFT");

    // 1. Submit for approval
    const submitted = ApprovalService.submitForApproval(post.id, "Editor");
    expect(submitted.status).toBe("PENDING_APPROVAL");

    // 2. Approve post
    const approved = ApprovalService.approvePost(post.id, "Chief Marketing Officer");
    expect(approved.status).toBe("APPROVED");
    expect(approved.approved_by).toBe("Chief Marketing Officer");
    expect(approved.approved_at).toBeDefined();

    // 3. Verify audit trail
    const history = ApprovalService.getApprovalHistory(post.id);
    expect(history).toHaveLength(2);
    expect(history[0].action).toBe("SUBMIT_FOR_APPROVAL");
    expect(history[0].actor).toBe("Editor");
    expect(history[1].action).toBe("APPROVE");
    expect(history[1].actor).toBe("Chief Marketing Officer");
  });

  it("handles rejection with mandatory feedback and subsequent resubmission", () => {
    const post = PostService.createPost({
      title: "Draft with Typo",
      masterContent: "Draft has brand guidelines violations.",
      platforms: ["x"],
    });

    ApprovalService.submitForApproval(post.id, "Junior Copywriter");

    // Rejection without reason must fail
    expect(() => {
      ApprovalService.rejectPost(post.id, "");
    }).toThrow("Mandatory feedback / rejection reason is required");

    // Reject with reason
    const rejected = ApprovalService.rejectPost(
      post.id,
      "Please remove competitor trademark and fix caption tone.",
      "Compliance Lead"
    );
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.rejection_reason).toBe("Please remove competitor trademark and fix caption tone.");

    // Update draft to fix issue
    PostService.updatePost(post.id, {
      masterContent: "Fixed content conforming strictly to brand guidelines.",
    });

    // Resubmit post
    const resubmitted = ApprovalService.resubmitPost(post.id, "Junior Copywriter");
    expect(resubmitted.status).toBe("PENDING_APPROVAL");

    // Verify complete audit history
    const history = ApprovalService.getApprovalHistory(post.id);
    expect(history).toHaveLength(3);
    expect(history[1].action).toBe("REJECT");
    expect(history[1].actor).toBe("Compliance Lead");
    expect(history[2].action).toBe("RESUBMIT");
  });

  it("transitions approved scheduled post to SCHEDULED status and activates jobs", () => {
    const post = PostService.createPost({
      title: "Scheduled Campaign Post",
      masterContent: "Going out on launch day.",
      platforms: ["x", "linkedin"],
      scheduledAt: "2026-12-25T08:00:00.000Z",
    });

    // Submitting a scheduled post sets it to PENDING_APPROVAL
    ApprovalService.submitForApproval(post.id, "Author");

    // Approving it activates SCHEDULED status because scheduledAt is set
    const approved = ApprovalService.approvePost(post.id, "Manager");
    expect(approved.status).toBe("SCHEDULED");
    expect(approved.approved_by).toBe("Manager");
  });

  it("blocks illegal status transitions", () => {
    const post = PostService.createPost({
      title: "Draft Post",
      masterContent: "Content",
    });

    // Cannot approve directly from DRAFT without submitting
    expect(() => {
      ApprovalService.approvePost(post.id, "Manager");
    }).toThrow("Cannot approve post with status \"DRAFT\"");

    // Cannot resubmit a DRAFT post
    expect(() => {
      ApprovalService.resubmitPost(post.id, "Author");
    }).toThrow("Only REJECTED posts can be resubmitted");
  });
});
