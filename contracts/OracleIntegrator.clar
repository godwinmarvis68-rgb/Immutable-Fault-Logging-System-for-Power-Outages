;; OracleIntegrator.clar

(define-constant CONTRACT-OWNER tx-sender)
(define-constant ERR-NOT-AUTHORIZED (err u300))
(define-constant ERR-ORACLE-NOT-REGISTERED (err u301))
(define-constant ERR-INVALID-SIGNATURE (err u302))
(define-constant ERR-INVALID-PAYLOAD (err u303))
(define-constant ERR-FAULT-ALREADY-LOGGED (err u304))
(define-constant ERR-INVALID-TIMESTAMP (err u305))
(define-constant ERR-SIGNATURE-EXPIRED (err u306))

(define-constant SIGNATURE-LENGTH u65)
(define-constant MAX-PAYLOAD-SIZE u512)

(define-data-var oracle-nonce uint u0)
(define-data-var fault-logger-principal principal (as-contract tx-sender))

(define-map registered-oracles
  principal
  {
    oracle-id: uint,
    name: (string-utf8 100),
    public-key: (buff 33),
    registered-at: uint,
    is-active: bool
  }
)

(define-map oracle-signatures
  uint
  {
    fault-id: uint,
    oracle: principal,
    signature: (buff 65),
    signed-at: uint
  }
)

(define-read-only (get-oracle (oracle principal))
  (map-get? registered-oracles oracle)
)

(define-read-only (get-oracle-by-id (oracle-id uint))
  (match (fold find-oracle-by-id
           (list u1 u2 u3 u4 u5 u6 u7 u8 u9 u10)
           none)
    result result
    none
  )
)

(define-private (find-oracle-by-id (id uint) (acc (optional principal)))
  (match acc
    found acc
    (match (map-get? registered-oracles (unwrap-panic (map-get? oracle-by-id id)))
      oracle (some (get oracle oracle))
      none
    )
  )
)

(define-map oracle-by-id uint principal)

(define-read-only (is-oracle-active (oracle principal))
  (match (map-get? registered-oracles oracle)
    data (get is-active data)
    false
  )
)

(define-read-only (get-total-oracles)
  (ok (var-get oracle-nonce))
)

(define-public (register-oracle
    (name (string-utf8 100))
    (public-key (buff 33))
  )
  (let (
    (oracle-id (+ (var-get oracle-nonce) u1))
    (existing (map-get? registered-oracles tx-sender))
  )
    (asserts! (is-none existing) ERR-ORACLE-NOT-REGISTERED)
    (asserts! (> (len name) u0) ERR-INVALID-PAYLOAD)
    (map-insert registered-oracles tx-sender
      {
        oracle-id: oracle-id,
        name: name,
        public-key: public-key,
        registered-at: block-height,
        is-active: true
      }
    )
    (map-insert oracle-by-id oracle-id tx-sender)
    (var-set oracle-nonce oracle-id)
    (print { event: "oracle-registered", oracle-id: oracle-id })
    (ok oracle-id)
  )
)

(define-public (deactivate-oracle (oracle principal))
  (let ((oracle-data (unwrap! (map-get? registered-oracles oracle) ERR-ORACLE-NOT-REGISTERED)))
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (map-set registered-oracles oracle
      (merge oracle-data { is-active: false })
    )
    (ok true)
  )
)

(define-public (set-fault-logger (logger principal))
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (var-set fault-logger-principal logger)
    (ok true)
  )
)

(define-public (submit-fault-payload
    (location-hash (string-ascii 64))
    (cause (string-ascii 50))
    (affected-users uint)
    (sensor-data-hash (string-ascii 64))
    (timestamp uint)
    (signature (buff 65))
  )
  (let (
    (oracle-data (unwrap! (map-get? registered-oracles tx-sender) ERR-ORACLE-NOT-REGISTERED))
    (payload-hash (sha256 (concat
      (concat (concat (concat location-hash cause) (to-consensus-buff? affected-users)) sensor-data-hash)
      (to-consensus-buff? timestamp)
    )))
  )
    (asserts! (get is-active oracle-data) ERR-ORACLE-NOT-REGISTERED)
    (asserts! (is-eq (len signature) SIGNATURE-LENGTH) ERR-INVALID-SIGNATURE)
    (asserts! (<= (- block-height timestamp) u100) ERR-SIGNATURE-EXPIRED)
    (asserts! (> timestamp (- block-height u100)) ERR-INVALID-TIMESTAMP)
    (asserts! (secp256k1-recover? payload-hash signature (get public-key oracle-data)) ERR-INVALID-SIGNATURE)
    (let ((fault-id (try! (contract-call? (var-get fault-logger-principal) log-fault
              location-hash cause affected-users sensor-data-hash))))
      (map-insert oracle-signatures (+ (var-get oracle-nonce) u1)
        {
          fault-id: (unwrap! fault-id ERR-INVALID-PAYLOAD),
          oracle: tx-sender,
          signature: signature,
          signed-at: block-height
        }
      )
      (ok fault-id)
    )
  )
)

(define-read-only (verify-oracle-signature
    (fault-id uint)
    (oracle principal)
  )
  (map-get? oracle-signatures
    (hash160 (concat (to-consensus-buff? fault-id) oracle))
  )
)

(define-read-only (get-oracle-fault-count (oracle principal))
  (fold count-oracle-faults
    (list u1 u2 u3 u4 u5 u6 u7 u8 u9 u10)
    u0
  )
)

(define-private (count-oracle-faults (id uint) (count uint))
  (match (map-get? oracle-signatures id)
    sig (if (is-eq (get oracle sig) oracle) (+ count u1) count)
    count
  )
)