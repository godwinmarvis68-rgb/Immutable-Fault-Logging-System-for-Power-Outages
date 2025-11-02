(define-constant CONTRACT-OWNER tx-sender)
(define-constant ERR-NOT-AUTHORIZED (err u100))
(define-constant ERR-INVALID-TIMESTAMP (err u101))
(define-constant ERR-FAULT-EXISTS (err u102))
(define-constant ERR-FAULT-NOT-FOUND (err u103))
(define-constant ERR-INVALID-STATUS (err u104))
(define-constant ERR-INVALID-LOCATION (err u105))
(define-constant ERR-INVALID-CAUSE (err u106))
(define-constant ERR-INVALID-AFFECTED (err u107))
(define-constant ERR-INVALID-HASH (err u108))
(define-constant ERR-NOT-REPORTER (err u109))
(define-constant ERR-ALREADY-RESOLVED (err u110))
(define-constant ERR-ALREADY-VERIFIED (err u111))
(define-constant ERR-INVALID-END-TIME (err u112))

(define-constant STATUS-REPORTED u0)
(define-constant STATUS-RESOLVED u1)
(define-constant STATUS-VERIFIED u2)

(define-data-var fault-nonce uint u0)
(define-data-var max-faults uint u1000000)

(define-map faults
  { fault-id: uint }
  {
    reporter: principal,
    start-time: uint,
    end-time: (optional uint),
    location-hash: (string-ascii 64),
    cause: (string-ascii 50),
    affected-users: uint,
    sensor-data-hash: (string-ascii 64),
    status: uint,
    reported-at: uint,
    verified-by: (optional principal),
    verification-time: (optional uint)
  }
)

(define-map fault-by-location
  (string-ascii 64)
  (list 1000 uint)
)

(define-read-only (get-fault (fault-id uint))
  (map-get? faults { fault-id: fault-id })
)

(define-read-only (get-faults-by-location (location-hash (string-ascii 64)))
  (map-get? fault-by-location location-hash)
)

(define-read-only (get-total-faults)
  (ok (var-get fault-nonce))
)

(define-read-only (is-fault-resolved (fault-id uint))
  (match (map-get? faults { fault-id: fault-id })
    fault (is-eq (get status fault) STATUS-RESOLVED)
    false
  )
)

(define-read-only (is-fault-verified (fault-id uint))
  (match (map-get? faults { fault-id: fault-id })
    fault (is-eq (get status fault) STATUS-VERIFIED)
    false
  )
)

(define-private (validate-location-hash (hash (string-ascii 64)))
  (if (and (> (len hash) u0) (<= (len hash) u64))
      (ok true)
      (err ERR-INVALID-LOCATION))
)

(define-private (validate-cause (cause (string-ascii 50)))
  (if (and (> (len cause) u0) (<= (len cause) u50))
      (ok true)
      (err ERR-INVALID-CAUSE))
)

(define-private (validate-affected-users (count uint))
  (if (> count u0)
      (ok true)
      (err ERR-INVALID-AFFECTED))
)

(define-private (validate-sensor-hash (hash (string-ascii 64)))
  (if (and (> (len hash) u0) (<= (len hash) u64))
      (ok true)
      (err ERR-INVALID-HASH))
)

(define-private (validate-end-time (start uint) (end uint))
  (if (> end start)
      (ok true)
      (err ERR-INVALID-END-TIME))
)

(define-public (log-fault
    (location-hash (string-ascii 64))
    (cause (string-ascii 50))
    (affected-users uint)
    (sensor-data-hash (string-ascii 64))
  )
  (let (
    (fault-id (+ (var-get fault-nonce) u1))
    (current-time block-height)
    (existing-list (default-to (list ) (map-get? fault-by-location location-hash)))
  )
    (try! (validate-location-hash location-hash))
    (try! (validate-cause cause))
    (try! (validate-affected-users affected-users))
    (try! (validate-sensor-hash sensor-data-hash))
    (asserts! (<= fault-id (var-get max-faults)) ERR-FAULT-EXISTS)
    (map-insert faults
      { fault-id: fault-id }
      {
        reporter: tx-sender,
        start-time: current-time,
        end-time: none,
        location-hash: location-hash,
        cause: cause,
        affected-users: affected-users,
        sensor-data-hash: sensor-data-hash,
        status: STATUS-REPORTED,
        reported-at: current-time,
        verified-by: none,
        verification-time: none
      }
    )
    (map-set fault-by-location
      location-hash
      (unwrap! (as-max-len? (append existing-list fault-id) u1000) (list ))
    )
    (var-set fault-nonce fault-id)
    (print { event: "fault-logged", fault-id: fault-id, location: location-hash })
    (ok fault-id)
  )
)

(define-public (resolve-fault (fault-id uint) (end-time uint))
  (let (
    (fault (unwrap! (map-get? faults { fault-id: fault-id }) ERR-FAULT-NOT-FOUND))
    (current-status (get status fault))
  )
    (asserts! (or (is-eq tx-sender (get reporter fault)) (is-eq tx-sender CONTRACT-OWNER)) ERR-NOT-AUTHORIZED)
    (asserts! (is-eq current-status STATUS-REPORTED) ERR-INVALID-STATUS)
    (asserts! (is-none (get end-time fault)) ERR-ALREADY-RESOLVED)
    (try! (validate-end-time (get start-time fault) end-time))
    (map-set faults { fault-id: fault-id }
      (merge fault
        {
          end-time: (some end-time),
          status: STATUS-RESOLVED
        }
      )
    )
    (print { event: "fault-resolved", fault-id: fault-id, end-time: end-time })
    (ok true)
  )
)

(define-public (verify-fault (fault-id uint))
  (let (
    (fault (unwrap! (map-get? faults { fault-id: fault-id }) ERR-FAULT-NOT-FOUND))
    (current-status (get status fault))
  )
    (asserts! (not (is-eq tx-sender (get reporter fault))) ERR-NOT-REPORTER)
    (asserts! (or (is-eq current-status STATUS-REPORTED) (is-eq current-status STATUS-RESOLVED)) ERR-INVALID-STATUS)
    (asserts! (is-none (get verified-by fault)) ERR-ALREADY-VERIFIED)
    (map-set faults { fault-id: fault-id }
      (merge fault
        {
          status: STATUS-VERIFIED,
          verified-by: (some tx-sender),
          verification-time: (some block-height)
        }
      )
    )
    (print { event: "fault-verified", fault-id: fault-id, verifier: tx-sender })
    (ok true)
  )
)

(define-public (update-sensor-hash (fault-id uint) (new-hash (string-ascii 64)))
  (let ((fault (unwrap! (map-get? faults { fault-id: fault-id }) ERR-FAULT-NOT-FOUND)))
    (asserts! (is-eq tx-sender (get reporter fault)) ERR-NOT-AUTHORIZED)
    (asserts! (is-eq (get status fault) STATUS-REPORTED) ERR-INVALID-STATUS)
    (try! (validate-sensor-hash new-hash))
    (map-set faults { fault-id: fault-id }
      (merge fault { sensor-data-hash: new-hash })
    )
    (ok true)
  )
)

(define-read-only (get-outage-duration (fault-id uint))
  (match (map-get? faults { fault-id: fault-id })
    fault
      (match (get end-time fault)
        end (- end (get start-time fault))
        u0
      )
    u0
  )
)

(define-read-only (get-fault-count-by-cause (cause (string-ascii 50)))
  (fold check-cause
    (list u1 u2 u3 u4 u5 u6 u7 u8 u9 u10)
    u0
  )
)

(define-private (check-cause (id uint) (count uint))
  (match (map-get? faults { fault-id: id })
    fault (if (is-eq (get cause fault) "storm") (+ count u1) count)
    count
  )
)