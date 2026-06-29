package app

import "seedx-launchpad/backend/repositories"

var store *repositories.Store

func SetStore(s *repositories.Store) {
	store = s
}

func Store() *repositories.Store {
	return store
}
