import { describe, it, expect, beforeEach } from "vitest";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_TIMESTAMP = 101;
const ERR_FAULT_EXISTS = 102;
const ERR_FAULT_NOT_FOUND = 103;
const ERR_INVALID_STATUS = 104;
const ERR_INVALID_LOCATION = 105;
const ERR_INVALID_CAUSE = 106;
const ERR_INVALID_AFFECTED = 107;
const ERR_INVALID_HASH = 108;
const ERR_NOT_REPORTER = 109;
const ERR_ALREADY_RESOLVED = 110;
const ERR_ALREADY_VERIFIED = 111;
const ERR_INVALID_END_TIME = 112;

interface Fault {
  reporter: string;
  startTime: number;
  endTime: number | null;
  locationHash: string;
  cause: string;
  affectedUsers: number;
  sensorDataHash: string;
  status: number;
  reportedAt: number;
  verifiedBy: string | null;
  verificationTime: number | null;
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class FaultLoggerMock {
  state: {
    faultNonce: number;
    maxFaults: number;
    faults: Map<number, Fault>;
    faultByLocation: Map<string, number[]>;
  } = {
    faultNonce: 0,
    maxFaults: 1000000,
    faults: new Map(),
    faultByLocation: new Map(),
  };
  blockHeight: number = 100;
  caller: string = "ST1REPORTER";
  owner: string = "ST1OWNER";

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      faultNonce: 0,
      maxFaults: 1000000,
      faults: new Map(),
      faultByLocation: new Map(),
    };
    this.blockHeight = 100;
    this.caller = "ST1REPORTER";
  }

  logFault(
    locationHash: string,
    cause: string,
    affectedUsers: number,
    sensorDataHash: string
  ): Result<number> {
    if (locationHash.length === 0 || locationHash.length > 64)
      return { ok: false, value: ERR_INVALID_LOCATION };
    if (cause.length === 0 || cause.length > 50)
      return { ok: false, value: ERR_INVALID_CAUSE };
    if (affectedUsers <= 0) return { ok: false, value: ERR_INVALID_AFFECTED };
    if (sensorDataHash.length === 0 || sensorDataHash.length > 64)
      return { ok: false, value: ERR_INVALID_HASH };
    const faultId = this.state.faultNonce + 1;
    if (faultId > this.state.maxFaults)
      return { ok: false, value: ERR_FAULT_EXISTS };

    const fault: Fault = {
      reporter: this.caller,
      startTime: this.blockHeight,
      endTime: null,
      locationHash,
      cause,
      affectedUsers,
      sensorDataHash,
      status: 0,
      reportedAt: this.blockHeight,
      verifiedBy: null,
      verificationTime: null,
    };

    this.state.faults.set(faultId, fault);
    const list = this.state.faultByLocation.get(locationHash) || [];
    if (list.length >= 1000) list.shift();
    list.push(faultId);
    this.state.faultByLocation.set(locationHash, list);
    this.state.faultNonce = faultId;
    return { ok: true, value: faultId };
  }

  resolveFault(faultId: number, endTime: number): Result<boolean> {
    const fault = this.state.faults.get(faultId);
    if (!fault) return { ok: false, value: ERR_FAULT_NOT_FOUND };
    if (fault.reporter !== this.caller && this.caller !== this.owner)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (fault.status !== 0) return { ok: false, value: ERR_INVALID_STATUS };
    if (fault.endTime !== null)
      return { ok: false, value: ERR_ALREADY_RESOLVED };
    if (endTime <= fault.startTime)
      return { ok: false, value: ERR_INVALID_END_TIME };

    this.state.faults.set(faultId, { ...fault, endTime, status: 1 });
    return { ok: true, value: true };
  }

  verifyFault(faultId: number): Result<boolean> {
    const fault = this.state.faults.get(faultId);
    if (!fault) return { ok: false, value: ERR_FAULT_NOT_FOUND };
    if (fault.reporter === this.caller)
      return { ok: false, value: ERR_NOT_REPORTER };
    if (fault.status !== 0 && fault.status !== 1)
      return { ok: false, value: ERR_INVALID_STATUS };
    if (fault.verifiedBy !== null)
      return { ok: false, value: ERR_ALREADY_VERIFIED };

    this.state.faults.set(faultId, {
      ...fault,
      status: 2,
      verifiedBy: this.caller,
      verificationTime: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  updateSensorHash(faultId: number, newHash: string): Result<boolean> {
    const fault = this.state.faults.get(faultId);
    if (!fault) return { ok: false, value: ERR_FAULT_NOT_FOUND };
    if (fault.reporter !== this.caller)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (fault.status !== 0) return { ok: false, value: ERR_INVALID_STATUS };
    if (newHash.length === 0 || newHash.length > 64)
      return { ok: false, value: ERR_INVALID_HASH };

    this.state.faults.set(faultId, { ...fault, sensorDataHash: newHash });
    return { ok: true, value: true };
  }

  getFault(faultId: number): Fault | null {
    return this.state.faults.get(faultId) || null;
  }

  getFaultsByLocation(locationHash: string): number[] {
    return this.state.faultByLocation.get(locationHash) || [];
  }

  getTotalFaults(): number {
    return this.state.faultNonce;
  }

  getOutageDuration(faultId: number): number {
    const fault = this.state.faults.get(faultId);
    return fault && fault.endTime ? fault.endTime - fault.startTime : 0;
  }
}

describe("FaultLogger", () => {
  let contract: FaultLoggerMock;

  beforeEach(() => {
    contract = new FaultLoggerMock();
    contract.reset();
  });

  it("logs a new fault successfully", () => {
    const result = contract.logFault(
      "a".repeat(64),
      "storm",
      1500,
      "b".repeat(64)
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    expect(contract.getTotalFaults()).toBe(1);
    const fault = contract.getFault(1);
    expect(fault?.reporter).toBe("ST1REPORTER");
    expect(fault?.cause).toBe("storm");
    expect(fault?.status).toBe(0);
  });

  it("rejects empty location hash", () => {
    const result = contract.logFault("", "storm", 100, "b".repeat(64));
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LOCATION);
  });

  it("rejects invalid cause length", () => {
    const result = contract.logFault("a".repeat(64), "", 100, "b".repeat(64));
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CAUSE);
  });

  it("rejects zero affected users", () => {
    const result = contract.logFault(
      "a".repeat(64),
      "storm",
      0,
      "b".repeat(64)
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_AFFECTED);
  });

  it("groups faults by location", () => {
    contract.logFault("loc1", "storm", 100, "h1");
    contract.logFault("loc1", "equipment", 200, "h2");
    const ids = contract.getFaultsByLocation("loc1");
    expect(ids).toEqual([1, 2]);
  });

  it("resolves fault by reporter", () => {
    contract.logFault("loc", "storm", 100, "h");
    const result = contract.resolveFault(1, 150);
    expect(result.ok).toBe(true);
    const fault = contract.getFault(1);
    expect(fault?.status).toBe(1);
    expect(fault?.endTime).toBe(150);
  });

  it("allows owner to resolve any fault", () => {
    contract.logFault("loc", "storm", 100, "h");
    contract.caller = contract.owner;
    const result = contract.resolveFault(1, 200);
    expect(result.ok).toBe(true);
  });

  it("rejects resolve by non-reporter", () => {
    contract.logFault("loc", "storm", 100, "h");
    contract.caller = "ST2OTHER";
    const result = contract.resolveFault(1, 150);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("verifies fault by third party", () => {
    contract.logFault("loc", "storm", 100, "h");
    contract.caller = "ST2VERIFIER";
    const result = contract.verifyFault(1);
    expect(result.ok).toBe(true);
    const fault = contract.getFault(1);
    expect(fault?.status).toBe(2);
    expect(fault?.verifiedBy).toBe("ST2VERIFIER");
  });

  it("rejects self-verification", () => {
    contract.logFault("loc", "storm", 100, "h");
    const result = contract.verifyFault(1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_REPORTER);
  });

  it("updates sensor hash before resolution", () => {
    contract.logFault("loc", "storm", 100, "oldhash");
    const result = contract.updateSensorHash(1, "newhash");
    expect(result.ok).toBe(true);
    const fault = contract.getFault(1);
    expect(fault?.sensorDataHash).toBe("newhash");
  });

  it("rejects sensor update after resolution", () => {
    contract.logFault("loc", "storm", 100, "h");
    contract.resolveFault(1, 150);
    const result = contract.updateSensorHash(1, "new");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATUS);
  });

  it("calculates outage duration correctly", () => {
    contract.logFault("loc", "storm", 100, "h");
    contract.resolveFault(1, 400);
    const duration = contract.getOutageDuration(1);
    expect(duration).toBe(300);
  });

  it("caps location fault list at 1000", () => {
    for (let i = 0; i < 1005; i++) {
      contract.caller = `ST${i}`;
      contract.logFault("same", "storm", 1, "h");
    }
    const list = contract.getFaultsByLocation("same");
    expect(list.length).toBe(1000);
    expect(list[0]).toBe(6);
  });

  it("returns zero duration for unresolved", () => {
    contract.logFault("loc", "storm", 100, "h");
    expect(contract.getOutageDuration(1)).toBe(0);
  });

  it("returns null for non-existent fault", () => {
    expect(contract.getFault(999)).toBeNull();
  });
});
