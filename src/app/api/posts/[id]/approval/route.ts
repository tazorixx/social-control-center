import { NextRequest, NextResponse } from "next/server";
import { ApprovalService } from "@/lib/services/approval";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const history = ApprovalService.getApprovalHistory(id);
    return NextResponse.json({ history }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch approval history" },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const action = body.action;
    const actorHeader = req.headers.get("x-user-id");
    const actor = body.actor || actorHeader || undefined;

    let updatedPost;
    switch (action) {
      case "submit":
        updatedPost = ApprovalService.submitForApproval(id, actor);
        break;
      case "approve":
        updatedPost = ApprovalService.approvePost(id, actor);
        break;
      case "reject":
        if (!body.reason || !body.reason.trim()) {
          return NextResponse.json(
            { error: "A rejection reason is strictly required when rejecting a post." },
            { status: 400 }
          );
        }
        updatedPost = ApprovalService.rejectPost(id, body.reason, actor);
        break;
      case "resubmit":
        updatedPost = ApprovalService.resubmitPost(id, actor);
        break;
      default:
        return NextResponse.json(
          { error: `Invalid approval action "${action}". Allowed: submit, approve, reject, resubmit.` },
          { status: 400 }
        );
    }

    const history = ApprovalService.getApprovalHistory(id);
    return NextResponse.json({ post: updatedPost, history }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Approval action failed" },
      { status: 400 }
    );
  }
}
