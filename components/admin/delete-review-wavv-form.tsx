import { Trash2 } from "lucide-react";

import { deleteReviewWavv } from "@/app/admin/review/actions";
import { Button } from "@/components/ui/button";

type DeleteReviewWavvFormProps = {
  wavvId: string;
};

export function DeleteReviewWavvForm({ wavvId }: DeleteReviewWavvFormProps) {
  return (
    <form action={deleteReviewWavv}>
      <input type="hidden" name="wavvId" value={wavvId} />
      <Button
        type="submit"
        variant="outline"
        className="border-[#f0b8ae] text-[#b83225] hover:bg-[#fff1ee] hover:text-[#9f2b20]"
      >
        <Trash2 size={16} />
        Delete
      </Button>
    </form>
  );
}
