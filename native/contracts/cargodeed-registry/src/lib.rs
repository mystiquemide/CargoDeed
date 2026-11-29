//! cargodeed-registry: the Native-lane title registry of CargoDeed.
//!
//! A CargoDeed is the digital title to one shipment (an electronic bill of
//! lading). This contract is the registry of record: it says which account
//! holds each deed and whether the deed is still live.
//!
//! It is written to by exactly one account, its `controller`: the
//! CargoDeedHouse contract on the EVM lane, which reaches it through the
//! CrossVM bridge (0x...0901). CargoDeedHouse checks every ML-DSA-87
//! signature with the `pqcVerify` precompile before it calls here, and it
//! moves the payment in the same transaction, so a title transfer and its
//! payment both happen or neither does.
//!
//! Rules this contract enforces on its own, whatever the caller:
//! - only the controller writes;
//! - a bill of lading number is used once, ever (no cloned bills);
//! - a container carries at most one live deed at a time;
//! - only the current holder can transfer or surrender a deed;
//! - a surrendered deed never moves again.
//!
//! There is no admin and no migrate entry point, so nobody can change these
//! rules after instantiation.

use cosmwasm_schema::{cw_serde, QueryResponses};
use cosmwasm_std::{
    entry_point, to_json_binary, Addr, Binary, Deps, DepsMut, Env, MessageInfo, Order, Response,
    StdResult, Uint128,
};
use cw_storage_plus::{Item, Map};
use thiserror::Error;

/// Longest free-text field (goods description).
pub const MAX_TEXT: usize = 140;
/// Longest identifier (bill of lading number, container, port).
pub const MAX_ID: usize = 32;
/// Most transfers a single deed can record.
pub const MAX_HISTORY: usize = 32;
/// Most deeds returned by `latest`.
pub const MAX_LIMIT: u32 = 20;

#[cw_serde]
pub enum Status {
    /// The deed is live and can be transferred or surrendered.
    Issued,
    /// The holder surrendered it to collect the cargo. Terminal.
    Surrendered,
}

#[cw_serde]
pub struct Transfer {
    pub from: String,
    pub to: String,
    /// Price paid on the EVM lane for this transfer, in the payment token's
    /// smallest unit. Zero for a transfer without payment.
    pub price: Uint128,
    pub height: u64,
}

#[cw_serde]
pub struct Deed {
    pub id: u64,
    pub bl_number: String,
    pub container: String,
    pub goods: String,
    pub quantity: String,
    pub port_load: String,
    pub port_discharge: String,
    /// SHA-256 (hex) of the sealed trade documents envelope.
    pub docs_hash: String,
    /// EVM address (0x, lowercase) of the carrier that issued the deed.
    pub carrier: String,
    /// EVM address (0x, lowercase) of the current holder.
    pub holder: String,
    pub status: Status,
    pub issued_height: u64,
    pub history: Vec<Transfer>,
}

#[cw_serde]
pub struct InstantiateMsg {
    /// The only account allowed to write: the CargoDeedHouse EVM contract's
    /// own qor1 account.
    pub controller: String,
}

#[cw_serde]
pub enum ExecuteMsg {
    Issue {
        id: u64,
        bl_number: String,
        container: String,
        goods: String,
        quantity: String,
        port_load: String,
        port_discharge: String,
        docs_hash: String,
        carrier: String,
        holder: String,
    },
    Transfer {
        id: u64,
        from: String,
        to: String,
        price: Uint128,
    },
    Surrender {
        id: u64,
        holder: String,
    },
    /// Always refuses. Shows that a Native failure undoes the EVM side too.
    Fail {},
}

#[cw_serde]
#[derive(QueryResponses)]
pub enum QueryMsg {
    #[returns(ConfigResponse)]
    Config {},
    #[returns(Deed)]
    Deed { id: u64 },
    #[returns(Deed)]
    ByBl { bl_number: String },
    #[returns(CountResponse)]
    Count {},
    /// Newest deeds first, at most 20.
    #[returns(DeedsResponse)]
    Latest { limit: Option<u32> },
}

#[cw_serde]
pub struct ConfigResponse {
    pub controller: Addr,
}

#[cw_serde]
pub struct CountResponse {
    pub count: u64,
}

#[cw_serde]
pub struct DeedsResponse {
    pub deeds: Vec<Deed>,
}

#[derive(Error, Debug, PartialEq)]
pub enum ContractError {
    #[error("{0}")]
    Std(#[from] cosmwasm_std::StdError),
    #[error("only the controller can write to the registry")]
    Unauthorized,
    #[error("deed {0} already exists")]
    IdTaken(u64),
    #[error("bill of lading {0} was already issued")]
    DuplicateBl(String),
    #[error("container {0} already carries a live deed")]
    ContainerLive(String),
    #[error("deed {0} not found")]
    NotFound(u64),
    #[error("deed {0} was surrendered and can never move again")]
    Surrendered(u64),
    #[error("only the current holder can do this")]
    NotHolder,
    #[error("a deed cannot be transferred to its current holder")]
    SameHolder,
    #[error("deed {0} reached the maximum number of transfers")]
    HistoryFull(u64),
    #[error("invalid field: {0}")]
    BadField(&'static str),
    #[error("refused on purpose by the Native contract")]
    Refused,
}

const CONTROLLER: Item<Addr> = Item::new("controller");
const COUNT: Item<u64> = Item::new("count");
const DEEDS: Map<u64, Deed> = Map::new("deeds");
/// bill of lading number -> deed id, kept forever.
const BY_BL: Map<&str, u64> = Map::new("by_bl");
/// container -> live deed id, removed on surrender.
const LIVE_CONTAINER: Map<&str, u64> = Map::new("live_container");

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn instantiate(
    deps: DepsMut,
    _env: Env,
    _info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    let controller = deps.api.addr_validate(&msg.controller)?;
    CONTROLLER.save(deps.storage, &controller)?;
    COUNT.save(deps.storage, &0)?;
    Ok(Response::new()
        .add_attribute("action", "instantiate")
        .add_attribute("controller", controller))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn execute(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    if info.sender != CONTROLLER.load(deps.storage)? {
        return Err(ContractError::Unauthorized);
    }
    match msg {
        ExecuteMsg::Issue {
            id,
            bl_number,
            container,
            goods,
            quantity,
            port_load,
            port_discharge,
            docs_hash,
            carrier,
            holder,
        } => {
            let bl_number = ident(&bl_number, "bl_number")?;
            let container = ident(&container, "container")?;
            if DEEDS.has(deps.storage, id) {
                return Err(ContractError::IdTaken(id));
            }
            if BY_BL.has(deps.storage, &bl_number) {
                return Err(ContractError::DuplicateBl(bl_number));
            }
            if LIVE_CONTAINER.has(deps.storage, &container) {
                return Err(ContractError::ContainerLive(container));
            }
            let deed = Deed {
                id,
                bl_number: bl_number.clone(),
                container: container.clone(),
                goods: text(&goods, "goods")?,
                quantity: ident(&quantity, "quantity")?,
                port_load: ident(&port_load, "port_load")?,
                port_discharge: ident(&port_discharge, "port_discharge")?,
                docs_hash: hash(&docs_hash)?,
                carrier: evm_addr(&carrier, "carrier")?,
                holder: evm_addr(&holder, "holder")?,
                status: Status::Issued,
                issued_height: env.block.height,
                history: vec![],
            };
            DEEDS.save(deps.storage, id, &deed)?;
            BY_BL.save(deps.storage, &bl_number, &id)?;
            LIVE_CONTAINER.save(deps.storage, &container, &id)?;
            COUNT.update(deps.storage, |c| -> StdResult<u64> { Ok(c + 1) })?;
            Ok(Response::new()
                .add_attribute("action", "issue")
                .add_attribute("id", id.to_string())
                .add_attribute("bl_number", bl_number)
                .add_attribute("holder", &deed.holder)
                .set_data(to_json_binary(&deed)?))
        }
        ExecuteMsg::Transfer { id, from, to, price } => {
            let from = evm_addr(&from, "from")?;
            let to = evm_addr(&to, "to")?;
            let mut deed = live(deps.as_ref(), id)?;
            if deed.holder != from {
                return Err(ContractError::NotHolder);
            }
            if to == from {
                return Err(ContractError::SameHolder);
            }
            if deed.history.len() >= MAX_HISTORY {
                return Err(ContractError::HistoryFull(id));
            }
            deed.history.push(Transfer {
                from: from.clone(),
                to: to.clone(),
                price,
                height: env.block.height,
            });
            deed.holder = to.clone();
            DEEDS.save(deps.storage, id, &deed)?;
            Ok(Response::new()
                .add_attribute("action", "transfer")
                .add_attribute("id", id.to_string())
                .add_attribute("from", from)
                .add_attribute("to", to)
                .add_attribute("price", price)
                .set_data(to_json_binary(&deed)?))
        }
        ExecuteMsg::Surrender { id, holder } => {
            let holder = evm_addr(&holder, "holder")?;
            let mut deed = live(deps.as_ref(), id)?;
            if deed.holder != holder {
                return Err(ContractError::NotHolder);
            }
            deed.status = Status::Surrendered;
            DEEDS.save(deps.storage, id, &deed)?;
            LIVE_CONTAINER.remove(deps.storage, &deed.container);
            Ok(Response::new()
                .add_attribute("action", "surrender")
                .add_attribute("id", id.to_string())
                .add_attribute("holder", holder)
                .set_data(to_json_binary(&deed)?))
        }
        ExecuteMsg::Fail {} => Err(ContractError::Refused),
    }
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn query(deps: Deps, _env: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::Config {} => to_json_binary(&ConfigResponse {
            controller: CONTROLLER.load(deps.storage)?,
        }),
        QueryMsg::Deed { id } => to_json_binary(&DEEDS.load(deps.storage, id)?),
        QueryMsg::ByBl { bl_number } => {
            let id = BY_BL.load(deps.storage, bl_number.trim().to_ascii_uppercase().as_str())?;
            to_json_binary(&DEEDS.load(deps.storage, id)?)
        }
        QueryMsg::Count {} => to_json_binary(&CountResponse {
            count: COUNT.load(deps.storage)?,
        }),
        QueryMsg::Latest { limit } => {
            let n = limit.unwrap_or(10).min(MAX_LIMIT) as usize;
            let deeds = DEEDS
                .range(deps.storage, None, None, Order::Descending)
                .take(n)
                .map(|r| r.map(|(_, d)| d))
                .collect::<StdResult<Vec<_>>>()?;
            to_json_binary(&DeedsResponse { deeds })
        }
    }
}

fn live(deps: Deps, id: u64) -> Result<Deed, ContractError> {
    let deed = DEEDS
        .may_load(deps.storage, id)?
        .ok_or(ContractError::NotFound(id))?;
    if deed.status == Status::Surrendered {
        return Err(ContractError::Surrendered(id));
    }
    Ok(deed)
}

/// Identifiers: 1 to 32 characters of A-Z, 0-9, '-', '.', '/', ' '. Stored
/// upper case so "msku123" and "MSKU123" are the same bill.
fn ident(s: &str, field: &'static str) -> Result<String, ContractError> {
    let s = s.trim().to_ascii_uppercase();
    let ok = !s.is_empty()
        && s.len() <= MAX_ID
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'/' | b' '));
    if ok {
        Ok(s)
    } else {
        Err(ContractError::BadField(field))
    }
}

/// Free text: 1 to 140 printable ASCII characters, no quote or backslash.
fn text(s: &str, field: &'static str) -> Result<String, ContractError> {
    let s = s.trim();
    let ok = !s.is_empty()
        && s.len() <= MAX_TEXT
        && s.bytes().all(|b| (0x20..=0x7e).contains(&b) && b != b'"' && b != b'\\');
    if ok {
        Ok(s.to_string())
    } else {
        Err(ContractError::BadField(field))
    }
}

/// 64 hex characters, stored lower case.
fn hash(s: &str) -> Result<String, ContractError> {
    let s = s.trim().to_ascii_lowercase();
    if s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(s)
    } else {
        Err(ContractError::BadField("docs_hash"))
    }
}

/// 0x followed by 40 hex characters, stored lower case.
fn evm_addr(s: &str, field: &'static str) -> Result<String, ContractError> {
    let s = s.trim().to_ascii_lowercase();
    let ok = s.len() == 42
        && s.starts_with("0x")
        && s[2..].bytes().all(|b| b.is_ascii_hexdigit())
        && s[2..] != *"0000000000000000000000000000000000000000";
    if ok {
        Ok(s)
    } else {
        Err(ContractError::BadField(field))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use cosmwasm_std::from_json;
    use cosmwasm_std::testing::{message_info, mock_dependencies, mock_env, MockApi, MockQuerier, MockStorage};
    use cosmwasm_std::OwnedDeps;

    const CARRIER: &str = "0x1111111111111111111111111111111111111111";
    const EXPORTER: &str = "0x2222222222222222222222222222222222222222";
    const BUYER: &str = "0x3333333333333333333333333333333333333333";
    const HASH: &str = "ab00000000000000000000000000000000000000000000000000000000000001";

    type Deps_ = OwnedDeps<MockStorage, MockApi, MockQuerier>;

    fn setup() -> (Deps_, Addr) {
        let mut deps = mock_dependencies();
        let controller = deps.api.addr_make("house");
        let anyone = deps.api.addr_make("anyone");
        instantiate(
            deps.as_mut(),
            mock_env(),
            message_info(&anyone, &[]),
            InstantiateMsg { controller: controller.to_string() },
        )
        .unwrap();
        (deps, controller)
    }

    fn issue_msg(id: u64, bl: &str, container: &str) -> ExecuteMsg {
        ExecuteMsg::Issue {
            id,
            bl_number: bl.into(),
            container: container.into(),
            goods: "Cocoa beans, grade 1, 1,000 bags".into(),
            quantity: "62500 KG".into(),
            port_load: "GHTEM".into(),
            port_discharge: "NLRTM".into(),
            docs_hash: HASH.into(),
            carrier: CARRIER.into(),
            holder: EXPORTER.into(),
        }
    }

    fn run(deps: &mut Deps_, who: &Addr, msg: ExecuteMsg) -> Result<Response, ContractError> {
        execute(deps.as_mut(), mock_env(), message_info(who, &[]), msg)
    }

    fn deed(deps: &Deps_, id: u64) -> Deed {
        from_json(query(deps.as_ref(), mock_env(), QueryMsg::Deed { id }).unwrap()).unwrap()
    }

    #[test]
    fn issue_transfer_surrender() {
        let (mut deps, house) = setup();
        run(&mut deps, &house, issue_msg(1, "msku1234567", "MSKU7654321")).unwrap();
        let d = deed(&deps, 1);
        assert_eq!(d.bl_number, "MSKU1234567");
        assert_eq!(d.holder, EXPORTER);
        assert_eq!(d.status, Status::Issued);

        run(
            &mut deps,
            &house,
            ExecuteMsg::Transfer { id: 1, from: EXPORTER.into(), to: BUYER.into(), price: Uint128::new(5_000) },
        )
        .unwrap();
        let d = deed(&deps, 1);
        assert_eq!(d.holder, BUYER);
        assert_eq!(d.history.len(), 1);
        assert_eq!(d.history[0].price, Uint128::new(5_000));

        run(&mut deps, &house, ExecuteMsg::Surrender { id: 1, holder: BUYER.into() }).unwrap();
        assert_eq!(deed(&deps, 1).status, Status::Surrendered);

        let by_bl: Deed = from_json(
            query(deps.as_ref(), mock_env(), QueryMsg::ByBl { bl_number: " msku1234567 ".into() }).unwrap(),
        )
        .unwrap();
        assert_eq!(by_bl.id, 1);
    }

    #[test]
    fn only_the_controller_writes() {
        let (mut deps, _house) = setup();
        let mallory = deps.api.addr_make("mallory");
        assert_eq!(
            run(&mut deps, &mallory, issue_msg(1, "BL1", "C1")).unwrap_err(),
            ContractError::Unauthorized
        );
    }

    #[test]
    fn cloned_bills_are_refused() {
        let (mut deps, house) = setup();
        run(&mut deps, &house, issue_msg(1, "BL1", "C1")).unwrap();
        assert_eq!(
            run(&mut deps, &house, issue_msg(2, "bl1", "C2")).unwrap_err(),
            ContractError::DuplicateBl("BL1".into())
        );
        assert_eq!(
            run(&mut deps, &house, issue_msg(2, "BL2", "c1")).unwrap_err(),
            ContractError::ContainerLive("C1".into())
        );
        assert_eq!(run(&mut deps, &house, issue_msg(1, "BL3", "C3")).unwrap_err(), ContractError::IdTaken(1));
    }

    #[test]
    fn container_frees_up_after_surrender_but_bl_never_does() {
        let (mut deps, house) = setup();
        run(&mut deps, &house, issue_msg(1, "BL1", "C1")).unwrap();
        run(&mut deps, &house, ExecuteMsg::Surrender { id: 1, holder: EXPORTER.into() }).unwrap();
        run(&mut deps, &house, issue_msg(2, "BL2", "C1")).unwrap();
        assert_eq!(
            run(&mut deps, &house, issue_msg(3, "BL1", "C9")).unwrap_err(),
            ContractError::DuplicateBl("BL1".into())
        );
    }

    #[test]
    fn only_the_holder_moves_a_live_deed() {
        let (mut deps, house) = setup();
        run(&mut deps, &house, issue_msg(1, "BL1", "C1")).unwrap();
        let t = |from: &str, to: &str| ExecuteMsg::Transfer {
            id: 1,
            from: from.into(),
            to: to.into(),
            price: Uint128::zero(),
        };
        assert_eq!(run(&mut deps, &house, t(BUYER, CARRIER)).unwrap_err(), ContractError::NotHolder);
        assert_eq!(run(&mut deps, &house, t(EXPORTER, EXPORTER)).unwrap_err(), ContractError::SameHolder);
        assert_eq!(
            run(&mut deps, &house, ExecuteMsg::Surrender { id: 1, holder: BUYER.into() }).unwrap_err(),
            ContractError::NotHolder
        );
        run(&mut deps, &house, ExecuteMsg::Surrender { id: 1, holder: EXPORTER.into() }).unwrap();
        assert_eq!(run(&mut deps, &house, t(EXPORTER, BUYER)).unwrap_err(), ContractError::Surrendered(1));
        assert_eq!(run(&mut deps, &house, t(EXPORTER, BUYER)).unwrap_err(), ContractError::Surrendered(1));
        let missing = ExecuteMsg::Transfer { id: 9, from: EXPORTER.into(), to: BUYER.into(), price: Uint128::zero() };
        assert_eq!(run(&mut deps, &house, missing).unwrap_err(), ContractError::NotFound(9));
    }

    #[test]
    fn bad_fields_are_refused() {
        let (mut deps, house) = setup();
        let mut m = issue_msg(1, "BL1", "C1");
        if let ExecuteMsg::Issue { ref mut goods, .. } = m {
            *goods = "x\"},\"fail\":{".into();
        }
        assert_eq!(run(&mut deps, &house, m).unwrap_err(), ContractError::BadField("goods"));
        let mut m = issue_msg(1, "BL1", "C1");
        if let ExecuteMsg::Issue { ref mut docs_hash, .. } = m {
            *docs_hash = "abc".into();
        }
        assert_eq!(run(&mut deps, &house, m).unwrap_err(), ContractError::BadField("docs_hash"));
        let mut m = issue_msg(1, "BL1", "C1");
        if let ExecuteMsg::Issue { ref mut holder, .. } = m {
            *holder = "0x0000000000000000000000000000000000000000".into();
        }
        assert_eq!(run(&mut deps, &house, m).unwrap_err(), ContractError::BadField("holder"));
        assert_eq!(
            run(&mut deps, &house, issue_msg(1, "BL\"1", "C1")).unwrap_err(),
            ContractError::BadField("bl_number")
        );
        assert_eq!(run(&mut deps, &house, ExecuteMsg::Fail {}).unwrap_err(), ContractError::Refused);
    }

    #[test]
    fn latest_is_newest_first() {
        let (mut deps, house) = setup();
        for i in 1..=3 {
            run(&mut deps, &house, issue_msg(i, &format!("BL{i}"), &format!("C{i}"))).unwrap();
        }
        let l: DeedsResponse =
            from_json(query(deps.as_ref(), mock_env(), QueryMsg::Latest { limit: Some(2) }).unwrap()).unwrap();
        assert_eq!(l.deeds.iter().map(|d| d.id).collect::<Vec<_>>(), vec![3, 2]);
        let c: CountResponse = from_json(query(deps.as_ref(), mock_env(), QueryMsg::Count {}).unwrap()).unwrap();
        assert_eq!(c.count, 3);
    }

    #[test]
    fn history_is_bounded() {
        let (mut deps, house) = setup();
        run(&mut deps, &house, issue_msg(1, "BL1", "C1")).unwrap();
        let (a, b) = (EXPORTER, BUYER);
        for i in 0..MAX_HISTORY {
            let (from, to) = if i % 2 == 0 { (a, b) } else { (b, a) };
            run(&mut deps, &house, ExecuteMsg::Transfer { id: 1, from: from.into(), to: to.into(), price: Uint128::new(i as u128) })
                .unwrap();
        }
        assert_eq!(deed(&deps, 1).history.len(), MAX_HISTORY);
        let next = ExecuteMsg::Transfer { id: 1, from: EXPORTER.into(), to: BUYER.into(), price: Uint128::zero() };
        assert_eq!(run(&mut deps, &house, next).unwrap_err(), ContractError::HistoryFull(1));
    }

    #[test]
    fn latest_is_capped_at_twenty() {
        let (mut deps, house) = setup();
        for i in 1..=25 {
            run(&mut deps, &house, issue_msg(i, &format!("BL{i}"), &format!("C{i}"))).unwrap();
        }
        let l: DeedsResponse =
            from_json(query(deps.as_ref(), mock_env(), QueryMsg::Latest { limit: Some(100) }).unwrap()).unwrap();
        assert_eq!(l.deeds.len(), 20);
        assert_eq!(l.deeds[0].id, 25);
        let d: DeedsResponse = from_json(query(deps.as_ref(), mock_env(), QueryMsg::Latest { limit: None }).unwrap()).unwrap();
        assert_eq!(d.deeds.len(), 10);
    }

    #[test]
    fn unknown_bill_and_deed_queries_fail() {
        let (deps, _house) = setup();
        assert!(query(deps.as_ref(), mock_env(), QueryMsg::ByBl { bl_number: "NOPE".into() }).is_err());
        assert!(query(deps.as_ref(), mock_env(), QueryMsg::Deed { id: 7 }).is_err());
    }

    #[test]
    fn addresses_are_normalised_and_checked() {
        let (mut deps, house) = setup();
        let mut m = issue_msg(1, "BL1", "C1");
        if let ExecuteMsg::Issue { ref mut holder, .. } = m {
            *holder = "0xABCDEFabcdef0000000000000000000000000001".into();
        }
        run(&mut deps, &house, m).unwrap();
        assert_eq!(deed(&deps, 1).holder, "0xabcdefabcdef0000000000000000000000000001");
        for bad in ["abcdefabcdef00000000000000000000000000000001", "0x123", "0xZZcdefabcdef0000000000000000000000000001", "qor1xyz"] {
            let t = ExecuteMsg::Transfer { id: 1, from: "0xabcdefabcdef0000000000000000000000000001".into(), to: bad.into(), price: Uint128::zero() };
            assert_eq!(run(&mut deps, &house, t).unwrap_err(), ContractError::BadField("to"));
        }
    }

    #[test]
    fn identifiers_accept_only_the_allowed_alphabet() {
        let (mut deps, house) = setup();
        for (i, bl) in ["BL-1", "BL.1", "BL/1", "BL 1", "bl1x"].iter().enumerate() {
            run(&mut deps, &house, issue_msg(i as u64 + 1, bl, &format!("C{i}"))).unwrap();
        }
        for bad in ["BL#1", "BL_1", "BL\"1", "", "BL1BL1BL1BL1BL1BL1BL1BL1BL1BL1BL1"] {
            assert_eq!(run(&mut deps, &house, issue_msg(99, bad, "C99")).unwrap_err(), ContractError::BadField("bl_number"));
        }
    }

    #[test]
    fn instantiate_checks_the_controller() {
        let mut deps = mock_dependencies();
        let anyone = deps.api.addr_make("anyone");
        let res = instantiate(
            deps.as_mut(),
            mock_env(),
            message_info(&anyone, &[]),
            InstantiateMsg { controller: "not an address".into() },
        );
        assert!(res.is_err());
    }

    #[test]
    fn controller_is_queryable() {
        let (deps, house) = setup();
        let c: ConfigResponse = from_json(query(deps.as_ref(), mock_env(), QueryMsg::Config {}).unwrap()).unwrap();
        assert_eq!(c.controller, house);
    }
}
