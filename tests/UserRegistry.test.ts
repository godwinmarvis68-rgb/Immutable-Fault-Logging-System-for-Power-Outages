import { describe, it, expect, beforeEach } from "vitest";

const ERR_NOT_AUTHORIZED = 200;
const ERR_ALREADY_REGISTERED = 201;
const ERR_NOT_REGISTERED = 202;
const ERR_INVALID_NAME = 203;
const ERR_INVALID_ROLE = 204;
const ERR_INVALID_LOCATION = 205;

const ROLE_UTILITY = 0;
const ROLE_CUSTOMER = 1;
const ROLE_INSURER = 2;
const ROLE_REGULATOR = 3;
const ROLE_ORACLE = 4;

interface User {
  userId: number;
  name: string;
  role: number;
  locationHash: string;
  registeredAt: number;
  isActive: boolean;
  verified: boolean;
}

interface RolePermissions {
  canLogFault: boolean;
  canResolveFault: boolean;
  canVerifyFault: boolean;
  canViewAnalytics: boolean;
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class UserRegistryMock {
  state: {
    userNonce: number;
    users: Map<string, User>;
    userById: Map<number, string>;
    rolePermissions: Map<number, RolePermissions>;
  } = {
    userNonce: 0,
    users: new Map(),
    userById: new Map(),
    rolePermissions: new Map(),
  };
  blockHeight: number = 200;
  caller: string = "ST1USER";
  owner: string = "ST1OWNER";

  constructor() {
    this.reset();
    this.initDefaultPermissions();
  }

  reset() {
    this.state = {
      userNonce: 0,
      users: new Map(),
      userById: new Map(),
      rolePermissions: new Map(),
    };
    this.blockHeight = 200;
    this.caller = "ST1USER";
  }

  initDefaultPermissions() {
    this.state.rolePermissions.set(ROLE_UTILITY, {
      canLogFault: true,
      canResolveFault: true,
      canVerifyFault: false,
      canViewAnalytics: true,
    });
    this.state.rolePermissions.set(ROLE_CUSTOMER, {
      canLogFault: false,
      canResolveFault: false,
      canVerifyFault: false,
      canViewAnalytics: true,
    });
    this.state.rolePermissions.set(ROLE_INSURER, {
      canLogFault: false,
      canResolveFault: false,
      canVerifyFault: true,
      canViewAnalytics: true,
    });
    this.state.rolePermissions.set(ROLE_REGULATOR, {
      canLogFault: false,
      canResolveFault: false,
      canVerifyFault: true,
      canViewAnalytics: true,
    });
    this.state.rolePermissions.set(ROLE_ORACLE, {
      canLogFault: true,
      canResolveFault: false,
      canVerifyFault: true,
      canViewAnalytics: true,
    });
  }

  registerUser(
    name: string,
    role: number,
    locationHash: string
  ): Result<number> {
    if (this.state.users.has(this.caller))
      return { ok: false, value: ERR_ALREADY_REGISTERED };
    if (!name || name.length > 100)
      return { ok: false, value: ERR_INVALID_NAME };
    if (![0, 1, 2, 3, 4].includes(role))
      return { ok: false, value: ERR_INVALID_ROLE };
    if (!locationHash || locationHash.length > 64)
      return { ok: false, value: ERR_INVALID_LOCATION };

    const userId = this.state.userNonce + 1;
    const user: User = {
      userId,
      name,
      role,
      locationHash,
      registeredAt: this.blockHeight,
      isActive: true,
      verified: false,
    };

    this.state.users.set(this.caller, user);
    this.state.userById.set(userId, this.caller);
    this.state.userNonce = userId;
    return { ok: true, value: userId };
  }

  updateUserName(newName: string): Result<boolean> {
    const user = this.state.users.get(this.caller);
    if (!user) return { ok: false, value: ERR_NOT_REGISTERED };
    if (!newName || newName.length > 100)
      return { ok: false, value: ERR_INVALID_NAME };

    this.state.users.set(this.caller, { ...user, name: newName });
    return { ok: true, value: true };
  }

  updateUserLocation(newLocation: string): Result<boolean> {
    const user = this.state.users.get(this.caller);
    if (!user) return { ok: false, value: ERR_NOT_REGISTERED };
    if (!newLocation || newLocation.length > 64)
      return { ok: false, value: ERR_INVALID_LOCATION };

    this.state.users.set(this.caller, { ...user, locationHash: newLocation });
    return { ok: true, value: true };
  }

  deactivateUser(): Result<boolean> {
    const user = this.state.users.get(this.caller);
    if (!user) return { ok: false, value: ERR_NOT_REGISTERED };

    this.state.users.set(this.caller, { ...user, isActive: false });
    return { ok: true, value: true };
  }

  verifyUser(user: string): Result<boolean> {
    if (this.caller !== this.owner)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    const userData = this.state.users.get(user);
    if (!userData) return { ok: false, value: ERR_NOT_REGISTERED };

    this.state.users.set(user, { ...userData, verified: true });
    return { ok: true, value: true };
  }

  setRolePermissions(
    role: number,
    canLog: boolean,
    canResolve: boolean,
    canVerify: boolean,
    canView: boolean
  ): Result<boolean> {
    if (this.caller !== this.owner)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (![0, 1, 2, 3, 4].includes(role))
      return { ok: false, value: ERR_INVALID_ROLE };

    this.state.rolePermissions.set(role, {
      canLogFault: canLog,
      canResolveFault: canResolve,
      canVerifyFault: canVerify,
      canViewAnalytics: canView,
    });
    return { ok: true, value: true };
  }

  getUser(user: string): User | null {
    return this.state.users.get(user) || null;
  }

  getUserById(userId: number): User | null {
    const principal = this.state.userById.get(userId);
    return principal ? this.state.users.get(principal) || null : null;
  }

  getTotalUsers(): number {
    return this.state.userNonce;
  }

  canUserLogFault(user: string): boolean {
    const userData = this.state.users.get(user);
    if (!userData) return false;
    const perms = this.state.rolePermissions.get(userData.role);
    return perms?.canLogFault || false;
  }

  canUserResolveFault(user: string): boolean {
    const userData = this.state.users.get(user);
    if (!userData) return false;
    const perms = this.state.rolePermissions.get(userData.role);
    return perms?.canResolveFault || false;
  }

  canUserVerifyFault(user: string): boolean {
    const userData = this.state.users.get(user);
    if (!userData) return false;
    const perms = this.state.rolePermissions.get(userData.role);
    return perms?.canVerifyFault || false;
  }
}

describe("UserRegistry", () => {
  let contract: UserRegistryMock;

  beforeEach(() => {
    contract = new UserRegistryMock();
    contract.reset();
  });

  it("registers a utility user successfully", () => {
    const result = contract.registerUser(
      "GridCorp",
      ROLE_UTILITY,
      "a".repeat(64)
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    const user = contract.getUser("ST1USER");
    expect(user?.name).toBe("GridCorp");
    expect(user?.role).toBe(ROLE_UTILITY);
    expect(user?.isActive).toBe(true);
  });

  it("rejects duplicate registration", () => {
    contract.registerUser("GridCorp", ROLE_UTILITY, "a".repeat(64));
    const result = contract.registerUser(
      "GridCorp2",
      ROLE_UTILITY,
      "b".repeat(64)
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_REGISTERED);
  });

  it("rejects invalid role", () => {
    const result = contract.registerUser("Invalid", 99, "a".repeat(64));
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ROLE);
  });

  it("allows name update", () => {
    contract.registerUser("OldName", ROLE_CUSTOMER, "loc");
    const result = contract.updateUserName("NewName");
    expect(result.ok).toBe(true);
    const user = contract.getUser("ST1USER");
    expect(user?.name).toBe("NewName");
  });

  it("allows location update", () => {
    contract.registerUser("User", ROLE_CUSTOMER, "oldloc");
    const result = contract.updateUserLocation("newloc".padEnd(64, "0"));
    expect(result.ok).toBe(true);
    const user = contract.getUser("ST1USER");
    expect(user?.locationHash).toBe("newloc".padEnd(64, "0"));
  });

  it("deactivates user", () => {
    contract.registerUser("User", ROLE_CUSTOMER, "loc");
    const result = contract.deactivateUser();
    expect(result.ok).toBe(true);
    const user = contract.getUser("ST1USER");
    expect(user?.isActive).toBe(false);
  });

  it("verifies user by owner", () => {
    contract.registerUser("User", ROLE_CUSTOMER, "loc");
    contract.caller = contract.owner;
    const result = contract.verifyUser("ST1USER");
    expect(result.ok).toBe(true);
    const user = contract.getUser("ST1USER");
    expect(user?.verified).toBe(true);
  });

  it("rejects verify by non-owner", () => {
    contract.registerUser("User", ROLE_CUSTOMER, "loc");
    const result = contract.verifyUser("ST1USER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("sets role permissions by owner", () => {
    contract.caller = contract.owner;
    const result = contract.setRolePermissions(
      ROLE_CUSTOMER,
      true,
      false,
      false,
      true
    );
    expect(result.ok).toBe(true);
    expect(contract.canUserLogFault("ST1USER")).toBe(false);
  });

  it("retrieves user by ID", () => {
    contract.registerUser("User", ROLE_CUSTOMER, "loc");
    const user = contract.getUserById(1);
    expect(user?.name).toBe("User");
  });

  it("counts total users", () => {
    contract.registerUser("U1", ROLE_CUSTOMER, "loc");
    contract.caller = "ST2";
    contract.registerUser("U2", ROLE_UTILITY, "loc");
    expect(contract.getTotalUsers()).toBe(2);
  });

  it("rejects empty name", () => {
    const result = contract.registerUser("", ROLE_CUSTOMER, "loc");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_NAME);
  });

  it("rejects long location hash", () => {
    const result = contract.registerUser("User", ROLE_CUSTOMER, "a".repeat(65));
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LOCATION);
  });

  it("handles non-existent user gracefully", () => {
    expect(contract.getUser("ST999")).toBeNull();
  });
});
