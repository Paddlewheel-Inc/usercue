export const BOARD_VISIBILITIES = ["public", "members", "roles"] as const;
export type BoardVisibility = (typeof BOARD_VISIBILITIES)[number];

export const POST_VISIBILITIES = ["public", "staff", "roles"] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];

export const BOARD_VISIBILITY_LABELS: Record<BoardVisibility, string> = {
  public: "Everyone",
  members: "Signed-in members",
  roles: "Chosen roles",
};

export const POST_VISIBILITY_LABELS: Record<PostVisibility, string> = {
  public: "Everyone who can see the board",
  staff: "Staff only",
  roles: "Staff and chosen roles",
};
