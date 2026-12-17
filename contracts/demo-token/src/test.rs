extern crate std;

use crate::{DemoToken, DemoTokenClient, Error};
use soroban_sdk::{testutils::Address as _, Address, Env, String};

fn setup<'a>() -> (Env, DemoTokenClient<'a>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let id = env.register(
        DemoToken,
        (admin.clone(), 7u32, String::from_str(&env, "Demo Soroban Token"), String::from_str(&env, "DSOR")),
    );
    (env.clone(), DemoTokenClient::new(&env, &id), admin)
}

#[test]
fn mint_and_transfer() {
    let (env, t, _) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    t.mint(&a, &100);
    t.transfer(&a, &b, &40);
    assert_eq!((t.balance(&a), t.balance(&b)), (60, 40));
    assert_eq!(t.symbol(), String::from_str(&env, "DSOR"));
    assert_eq!(t.decimals(), 7);
}

#[test]
fn cannot_overspend_or_send_negative() {
    let (env, t, _) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    t.mint(&a, &10);
    assert_eq!(t.try_transfer(&a, &b, &11), Err(Ok(Error::InsufficientBalance.into())));
    assert_eq!(t.try_transfer(&a, &b, &-1), Err(Ok(Error::NegativeAmount.into())));
    assert_eq!(t.balance(&a), 10);
}

#[test]
fn transfer_needs_the_senders_auth() {
    let (env, t, _) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    t.mint(&a, &10);
    env.set_auths(&[]);
    assert!(t.try_transfer(&a, &b, &1).is_err());
    assert_eq!(t.balance(&a), 10);
}

#[test]
fn allowance_is_spent_once() {
    let (env, t, _) = setup();
    let (a, s, b) = (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    t.mint(&a, &10);
    t.approve(&a, &s, &5, &(env.ledger().sequence() + 100));
    t.transfer_from(&s, &a, &b, &5);
    assert_eq!(t.try_transfer_from(&s, &a, &b, &1), Err(Ok(Error::InsufficientAllowance.into())));
    assert_eq!((t.balance(&a), t.balance(&b), t.allowance(&a, &s)), (5, 5, 0));
}

#[test]
fn balances_cannot_overflow() {
    let (env, t, _) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    t.mint(&a, &i128::MAX);
    assert_eq!(t.try_mint(&a, &1), Err(Ok(Error::Overflow.into())));
    t.mint(&b, &1);
    assert_eq!(t.try_transfer(&b, &a, &1), Err(Ok(Error::Overflow.into())));
    assert_eq!((t.balance(&a), t.balance(&b)), (i128::MAX, 1));
}

#[test]
fn spending_zero_needs_no_allowance() {
    let (env, t, _) = setup();
    let (a, s, b) = (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    t.mint(&a, &10);
    t.transfer_from(&s, &a, &b, &0);
    assert_eq!(t.try_transfer_from(&s, &a, &b, &1), Err(Ok(Error::InsufficientAllowance.into())));
    assert_eq!((t.balance(&a), t.balance(&b)), (10, 0));
}
