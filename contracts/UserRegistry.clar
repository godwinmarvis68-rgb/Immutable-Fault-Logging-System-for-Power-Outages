
(define-constant CONTRACT-OWNER tx-sender)
(define-constant ERR-NOT-AUTHORIZED (err u200))
(define-constant ERR-ALREADY-REGISTERED (err u201))
(define-constant ERR-NOT-REGISTERED (err u202))
(define-constant ERR-INVALID-NAME (err u203))
(define-constant ERR-INVALID-ROLE (err u204))
(define-constant ERR-INVALID-LOCATION (err u205))
(define-constant ERR-ROLE-NOT-ALLOWED (err u206))

(define-constant ROLE-UTILITY u0)
(define-constant ROLE-CUSTOMER u1)
(define-constant ROLE-INSURER u2)
(define-constant ROLE-REGULATOR u3)
(define-constant ROLE-ORACLE u4)

(define-data-var user-nonce uint u0)

(define-map users
  principal
  {
    user-id: uint,
    name: (string-utf8 100),
    role: uint,
    location-hash: (string-ascii 64),
    registered-at: uint,
    is-active: bool,
    verified: bool
  }
)

(define-map user-by-id
  uint
  principal
)

(define-map role-permissions
  uint
  { can-log-fault: bool, can-resolve-fault: bool, can-verify-fault: bool, can-view-analytics: bool }
)

(define-read-only (get-user (user principal))
  (map-get? users user)
)

(define-read-only (get-user-by-id (user-id uint))
  (match (map-get? user-by-id user-id)
    user-principal (map-get? users user-principal)
    none
  )
)

(define-read-only (get-user-id (user principal))
  (match (map-get? users user)
    user-data (get user-id user-data)
    u0
  )
)

(define-read-only (is-role-allowed (user principal) (role uint))
  (match (map-get? users user)
    user-data (is-eq (get role user-data) role)
    false
  )
)

(define-read-only (can-user-log-fault (user principal))
  (match (map-get? users user)
    user-data
      (match (map-get? role-permissions (get role user-data))
        perms (get can-log-fault perms)
        false
      )
    false
  )
)

(define-read-only (can-user-resolve-fault (user principal))
  (match (map-get? users user)
    user-data
      (match (map-get? role-permissions (get role user-data))
        perms (get can-resolve-fault perms)
        false
      )
    false
  )
)

(define-read-only (can-user-verify-fault (user principal))
  (match (map-get? users user)
    user-data
      (match (map-get? role-permissions (get role user-data))
        perms (get can-verify-fault perms)
        false
      )
    false
  )
)

(define-private (validate-name (name (string-utf8 100)))
  (if (and (> (len name) u0) (<= (len name) u100))
      (ok true)
      (err ERR-INVALID-NAME))
)

(define-private (validate-role (role uint))
  (if (or
        (is-eq role ROLE-UTILITY)
        (is-eq role ROLE-CUSTOMER)
        (is-eq role ROLE-INSURER)
        (is-eq role ROLE-REGULATOR)
        (is-eq role ROLE-ORACLE))
      (ok true)
      (err ERR-INVALID-ROLE))
)

(define-private (validate-location-hash (hash (string-ascii 64)))
  (if (and (> (len hash) u0) (<= (len hash) u64))
      (ok true)
      (err ERR-INVALID-LOCATION))
)

(define-public (register-user
    (name (string-utf8 100))
    (role uint)
    (location-hash (string-ascii 64))
  )
  (let (
    (user-id (+ (var-get user-nonce) u1))
    (existing (map-get? users tx-sender))
  )
    (asserts! (is-none existing) ERR-ALREADY-REGISTERED)
    (try! (validate-name name))
    (try! (validate-role role))
    (try! (validate-location-hash location-hash))
    (map-insert users tx-sender
      {
        user-id: user-id,
        name: name,
        role: role,
        location-hash: location-hash,
        registered-at: block-height,
        is-active: true,
        verified: false
      }
    )
    (map-insert user-by-id user-id tx-sender)
    (var-set user-nonce user-id)
    (print { event: "user-registered", user-id: user-id, role: role })
    (ok user-id)
  )
)

(define-public (update-user-name (new-name (string-utf8 100)))
  (let ((user (unwrap! (map-get? users tx-sender) ERR-NOT-REGISTERED)))
    (try! (validate-name new-name))
    (map-set users tx-sender
      (merge user { name: new-name })
    )
    (ok true)
  )
)

(define-public (update-user-location (new-location (string-ascii 64)))
  (let ((user (unwrap! (map-get? users tx-sender) ERR-NOT-REGISTERED)))
    (try! (validate-location-hash new-location))
    (map-set users tx-sender
      (merge user { location-hash: new-location })
    )
    (ok true)
  )
)

(define-public (deactivate-user)
  (let ((user (unwrap! (map-get? users tx-sender) ERR-NOT-REGISTERED)))
    (map-set users tx-sender
      (merge user { is-active: false })
    )
    (ok true)
  )
)

(define-public (verify-user (user principal))
  (let ((user-data (unwrap! (map-get? users user) ERR-NOT-REGISTERED)))
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (map-set users user
      (merge user-data { verified: true })
    )
    (ok true)
  )
)

(define-public (set-role-permissions
    (role uint)
    (can-log bool)
    (can-resolve bool)
    (can-verify bool)
    (can-view bool)
  )
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (try! (validate-role role))
    (map-set role-permissions role
      {
        can-log-fault: can-log,
        can-resolve-fault: can-resolve,
        can-verify-fault: can-verify,
        can-view-analytics: can-view
      }
    )
    (ok true)
  )
)

(define-read-only (get-total-users)
  (ok (var-get user-nonce))
)

(define-read-only (get-active-users-count)
  (fold count-active
    (list u1 u2 u3 u4 u5 u6 u7 u8 u9 u10)
    u0
  )
)

(define-private (count-active (id uint) (count uint))
  (match (map-get? user-by-id id)
    user-principal
      (match (map-get? users user-principal)
        user-data (if (get is-active user-data) (+ count u1) count)
        count
      )
    count
  )
)