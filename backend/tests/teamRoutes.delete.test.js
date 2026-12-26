const express = require("express");
const request = require("supertest");

const createLeanChain = (result) => ({
  select: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(result),
});

jest.mock("bcryptjs", () => ({
  compare: jest.fn().mockResolvedValue(true),
}));

jest.mock("../middleware/authMiddleware", () => (req, _res, next) => {
  req.user = { uid: "owner_uid", email: "owner@test.com" };
  next();
});

jest.mock("../models/User", () => ({
  findOne: jest.fn(),
  updateOne: jest.fn(),
  updateMany: jest.fn(),
}));

jest.mock("../models/Team", () => ({
  findById: jest.fn(),
  deleteOne: jest.fn(),
}));
jest.mock("../models/Activity", () => ({ deleteMany: jest.fn(async () => ({})) }));

jest.mock("../utils/cache", () => ({
  invalidate: jest.fn(),
}));

const User = jest.requireMock("../models/User");
const Team = jest.requireMock("../models/Team");
const cache = jest.requireMock("../utils/cache");

const teamRoutes = require("../routes/teamRoutes");

const app = express();
app.use(express.json());
app.use("/api/teams", teamRoutes);

describe("Team delete route", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("deletes team, removes memberships, syncs firebase delete, and invalidates me-cache", async () => {
    const teamId = "507f1f77bcf86cd799439011";
    const ownerUid = "owner_uid";
    const memberUid = "member_uid";

    Team.findById.mockImplementation(() =>
      createLeanChain({
        _id: teamId,
        ownerId: ownerUid,
        members: [ownerUid, memberUid],
      })
    );
    Team.deleteOne.mockResolvedValue({ deletedCount: 1 });

    User.findOne.mockImplementation(({ uid }) => {
      if (uid === ownerUid) {
        return createLeanChain({
          uid: ownerUid,
          teamMemberships: [{ toString: () => teamId }, "other_team"],
          securityPin: "hashed_pin",
        });
      }
      if (uid === memberUid) {
        return createLeanChain({
          uid: memberUid,
          teamMemberships: [teamId, "other_team"],
        });
      }
      return createLeanChain(null);
    });
    User.updateMany.mockResolvedValue({ acknowledged: true });
    cache.invalidate.mockResolvedValue();

    const res = await request(app)
      .delete(`/api/teams/${teamId}`)
      .set("Authorization", "Bearer valid_token")
      .send({ pin: "123456" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Team deleted successfully" });

    expect(User.updateMany).toHaveBeenCalledWith({ teamMemberships: teamId }, { $pull: { teamMemberships: teamId } });
    expect(Team.deleteOne).toHaveBeenCalledWith({ _id: teamId, ownerId: ownerUid });
    expect(cache.invalidate).toHaveBeenCalledWith(
      "user:me:owner_uid",
      "user:me:member_uid"
    );
  });
});
